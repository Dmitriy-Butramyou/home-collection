import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';

const DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  process.env.DATABASE_URL ||
  'postgres://collection:collection@localhost:5432/home_collection_test';

// Minimal valid 1x1 red PNG as base64 data URI
const TINY_PNG_DATA_URI =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
    srv.on('error', reject);
  });
}

async function waitForHealth(baseUrl, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Server did not become healthy at ${baseUrl} within ${timeoutMs}ms`);
}

async function api(baseUrl, endpoint, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await res.json().catch(() => null)
    : await res.text();
  return { status: res.status, headers: res.headers, data };
}

describe('PostgreSQL Multi-Family Collections Platform Integration', () => {
  let serverProc;
  let baseUrl;
  let tempUploadsDir;
  let pool;

  before(async () => {
    // Ensure a clean schema in the target test database
    pool = new pg.Pool({ connectionString: DATABASE_URL });
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');

    tempUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-uploads-test-'));
    const port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;

    const serverEntry = path.resolve(process.cwd(), 'dist/server.cjs');
    assert.ok(fs.existsSync(serverEntry), 'dist/server.cjs must be built before running integration tests');

    serverProc = spawn(process.execPath, [serverEntry], {
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(port),
        DATABASE_URL,
        UPLOADS_DIR: tempUploadsDir,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    serverProc.stderr.on('data', (chunk) => {
      process.stderr.write(`[server] ${chunk}`);
    });

    await waitForHealth(baseUrl);
  });

  after(async () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill('SIGTERM');
      await new Promise((resolve) => serverProc.once('exit', resolve));
    }
    if (pool) {
      await pool.end();
    }
    if (tempUploadsDir && fs.existsSync(tempUploadsDir)) {
      fs.rmSync(tempUploadsDir, { recursive: true, force: true });
    }
  });

  it('exercises multi-user auth, personal vs family collections, shared schema editing, 3rd-member status scaling, strict Guest privacy, uploads, search, and CSV', async () => {
    // 1. Register User A & User B, test login & session token
    const regA = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        email: 'alice@example.com',
        username: 'alice',
        displayName: 'Alice',
        password: 'password123',
      },
    });
    assert.equal(regA.status, 201);
    const tokenA = regA.data.token;
    const userAId = regA.data.principal.id;

    const regB = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        email: 'bob@example.com',
        username: 'bob',
        displayName: 'Bob',
        password: 'password123',
      },
    });
    assert.equal(regB.status, 201);
    const tokenB = regB.data.token;
    const userBId = regB.data.principal.id;

    // Verify login works with username or email
    const loginA = await api(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { identifier: 'alice', password: 'password123' },
    });
    assert.equal(loginA.status, 200);
    assert.equal(loginA.data.principal.username, 'alice');

    // Verify raw bearer token is NOT stored in sessions table (only SHA-256 hash)
    const rawSessionCheck = await pool.query(
      'SELECT token_hash FROM sessions WHERE token_hash = $1',
      [tokenA]
    );
    assert.equal(rawSessionCheck.rows.length, 0);

    // 2. User A creates a Personal collection -> User B gets 403
    const personalRes = await api(baseUrl, '/api/collections', {
      method: 'POST',
      token: tokenA,
      body: {
        name: 'Alice Secret Stash',
        description: 'Private personal collection',
        fields: [
          { fieldKey: 'name', catalogKey: 'name', label: 'Name', fieldType: 'text', isRequired: true, showOnCard: true, isFilterable: false, hiddenFromGuests: false },
        ],
      },
    });
    assert.equal(personalRes.status, 201);
    const personalColId = personalRes.data.collection.id;

    const bobPersonalTry = await api(baseUrl, `/api/collections/${personalColId}`, {
      token: tokenB,
    });
    assert.equal(bobPersonalTry.status, 403);

    // 3. User A creates a Family, generates an invite code, User B joins
    const famRes = await api(baseUrl, '/api/families', {
      method: 'POST',
      token: tokenA,
      body: { name: 'Home Household' },
    });
    assert.equal(famRes.status, 201);
    const familyId = famRes.data.family.id;

    const inviteRes = await api(baseUrl, `/api/families/${familyId}/invites`, {
      method: 'POST',
      token: tokenA,
      body: { expiresInDays: 7 },
    });
    assert.equal(inviteRes.status, 201);
    const inviteCode = inviteRes.data.invite.code;

    // User A creates a Shared collection with status tracking
    const sharedColRes = await api(baseUrl, '/api/collections', {
      method: 'POST',
      token: tokenA,
      body: {
        name: 'Family Books',
        description: 'Our shared bookshelf',
        icon: 'book-open',
        accentColor: 'amber',
        familyId,
        statusTrackingEnabled: true,
        statusTrackerName: 'Reading Status',
        fields: [
          { fieldKey: 'name', catalogKey: 'name', label: 'Title', fieldType: 'text', isRequired: true, showOnCard: true, isFilterable: false, hiddenFromGuests: false },
          { fieldKey: 'author', catalogKey: 'author', label: 'Author', fieldType: 'text', isRequired: false, showOnCard: true, isFilterable: true, hiddenFromGuests: false },
          { fieldKey: 'cover', catalogKey: 'cover', label: 'Cover', fieldType: 'image', isRequired: false, showOnCard: true, isFilterable: false, hiddenFromGuests: false },
          { fieldKey: 'price', catalogKey: 'price', label: 'Price', fieldType: 'currency', isRequired: false, showOnCard: true, isFilterable: false, hiddenFromGuests: true },
        ],
        statusLabels: [
          { label: 'Not Read', color: 'stone', isDefault: true, tracksCompletionDate: false },
          { label: 'Reading Now', color: 'amber', isDefault: false, tracksCompletionDate: false },
          { label: 'Finished', color: 'emerald', isDefault: false, tracksCompletionDate: true },
        ],
      },
    });
    assert.equal(sharedColRes.status, 201);
    const sharedCol = sharedColRes.data.collection;
    const sharedColId = sharedCol.id;

    // Bob joins via invite code
    const joinB = await api(baseUrl, '/api/families/join', {
      method: 'POST',
      token: tokenB,
      body: { code: inviteCode },
    });
    assert.equal(joinB.status, 200);
    assert.equal(joinB.data.family.members.length, 2);

    // Bob immediately sees the Shared collection in GET /api/collections
    const bobCols = await api(baseUrl, '/api/collections', { token: tokenB });
    assert.equal(bobCols.status, 200);
    assert.equal(bobCols.data.collections.length, 1);
    assert.equal(bobCols.data.collections[0].id, sharedColId);

    // 4. Shared Schema Editing: User B adds a new hidden custom field & renames a status label
    const updatedFields = [
      ...sharedCol.fields,
      {
        fieldKey: 'custom_secret_note',
        catalogKey: null,
        label: 'Secret Note',
        fieldType: 'text',
        options: [],
        isRequired: false,
        hiddenFromGuests: true,
        showOnCard: false,
        isFilterable: false,
      },
    ];
    const updatedStatusLabels = sharedCol.statusLabels.map((l) =>
      l.label === 'Finished' ? { ...l, label: 'Completed Book' } : l
    );

    const bobEditSchema = await api(baseUrl, `/api/collections/${sharedColId}`, {
      method: 'PUT',
      token: tokenB,
      body: {
        fields: updatedFields,
        statusLabels: updatedStatusLabels,
      },
    });
    assert.equal(bobEditSchema.status, 200);
    assert.equal(bobEditSchema.data.collection.fields.length, 5);
    const completedLabel = bobEditSchema.data.collection.statusLabels.find(
      (l) => l.label === 'Completed Book'
    );
    assert.ok(completedLabel);

    // 5. Local Photo Upload + Item Creation by User B
    const uploadRes = await api(baseUrl, `/api/uploads/${sharedColId}`, {
      method: 'POST',
      token: tokenB,
      body: { dataUrl: TINY_PNG_DATA_URI },
    });
    assert.equal(uploadRes.status, 201);
    const uploadedUrl = uploadRes.data.url;
    assert.match(uploadedUrl, /^\/uploads\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.webp$/i);

    // Serve uploaded WebP image
    const imgFetch = await fetch(`${baseUrl}${uploadedUrl}`);
    assert.equal(imgFetch.status, 200);
    assert.equal(imgFetch.headers.get('content-type'), 'image/webp');

    // Path traversal rejected
    const traversalFetch = await fetch(`${baseUrl}/uploads/${sharedColId}/..%2F..%2Fetc%2Fpasswd`);
    assert.equal(traversalFetch.status, 400);

    // User B adds two items (one with uploaded cover & secret hidden fields)
    const item1Res = await api(baseUrl, `/api/collections/${sharedColId}/items`, {
      method: 'POST',
      token: tokenB,
      body: {
        data: {
          name: 'Dune',
          author: 'Frank Herbert',
          cover: uploadedUrl,
          price: 29.99,
          custom_secret_note: 'SUPER_SECRET_VAULT_TOKEN_999',
        },
      },
    });
    assert.equal(item1Res.status, 201);
    const item1Id = item1Res.data.item.id;
    assert.equal(item1Res.data.item.memberStatuses.length, 2);

    const item2Res = await api(baseUrl, `/api/collections/${sharedColId}/items`, {
      method: 'POST',
      token: tokenA,
      body: {
        data: {
          name: '=FormulaTitle',
          author: 'Isaac Asimov',
          price: 15.5,
          custom_secret_note: 'Nothing special',
        },
      },
    });
    assert.equal(item2Res.status, 201);

    // 6. 3rd-Member Auto Status Scaling: User C joins via invite code
    const regC = await api(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        email: 'charlie@example.com',
        username: 'charlie',
        displayName: 'Charlie',
        password: 'password123',
      },
    });
    assert.equal(regC.status, 201);
    const tokenC = regC.data.token;
    const userCId = regC.data.principal.id;

    const joinC = await api(baseUrl, '/api/families/join', {
      method: 'POST',
      token: tokenC,
      body: { code: inviteCode },
    });
    assert.equal(joinC.status, 200);

    // Immediately fetch items -> 3 member status slots exist automatically (Alice, Bob, Charlie)
    const itemsForC = await api(baseUrl, `/api/collections/${sharedColId}/items`, {
      token: tokenC,
    });
    assert.equal(itemsForC.status, 200);
    const duneItem = itemsForC.data.items.find((i) => i.id === item1Id);
    assert.equal(duneItem.memberStatuses.length, 3);
    assert.deepEqual(
      duneItem.memberStatuses.map((s) => s.userId),
      [userAId, userBId, userCId]
    );

    // User C updates their own status to Completed Book with completion date
    const patchStatusC = await api(
      baseUrl,
      `/api/collections/${sharedColId}/items/${item1Id}/status`,
      {
        method: 'PATCH',
        token: tokenC,
        body: {
          userId: userCId,
          statusLabelId: completedLabel.id,
          completedAt: '2026-12-13',
        },
      }
    );
    assert.equal(patchStatusC.status, 200);
    const charlieStatus = patchStatusC.data.memberStatuses.find((s) => s.userId === userCId);
    assert.equal(charlieStatus.statusLabel, 'Completed Book');
    assert.equal(charlieStatus.completedAt, '2026-12-13');

    // 7. Named Guest Account & Privacy Enforcement
    const guestCreate = await api(baseUrl, '/api/guests', {
      method: 'POST',
      token: tokenA,
      body: {
        username: 'guest_friend',
        displayName: 'Friend Guest',
        password: 'guest-pin-42',
        familyId,
        collectionIds: [sharedColId], // ONLY sharedColId, NOT personalColId
      },
    });
    assert.equal(guestCreate.status, 201);

    const guestLogin = await api(baseUrl, '/api/auth/guest-login', {
      method: 'POST',
      body: { username: 'guest_friend', password: 'guest-pin-42' },
    });
    assert.equal(guestLogin.status, 200);
    const guestToken = guestLogin.data.token;

    // Guest sees ONLY sharedColId
    const guestCols = await api(baseUrl, '/api/collections', { token: guestToken });
    assert.equal(guestCols.status, 200);
    assert.equal(guestCols.data.collections.length, 1);
    assert.equal(guestCols.data.collections[0].id, sharedColId);

    // Guest cannot access personalColId
    const guestDeniedPersonal = await api(baseUrl, `/api/collections/${personalColId}`, {
      token: guestToken,
    });
    assert.equal(guestDeniedPersonal.status, 403);

    // Guest collection detail strips hidden fields & statuses
    const guestColDetail = await api(baseUrl, `/api/collections/${sharedColId}`, {
      token: guestToken,
    });
    assert.equal(guestColDetail.status, 200);
    const guestFieldKeys = guestColDetail.data.collection.fields.map((f) => f.fieldKey);
    assert.equal(guestFieldKeys.includes('price'), false);
    assert.equal(guestFieldKeys.includes('custom_secret_note'), false);
    assert.equal(guestColDetail.data.collection.statusTrackingEnabled, false);
    assert.equal(guestColDetail.data.collection.trackedMembers.length, 0);

    // Guest items strip hidden data & memberStatuses
    const guestItems = await api(baseUrl, `/api/collections/${sharedColId}/items`, {
      token: guestToken,
    });
    assert.equal(guestItems.status, 200);
    const guestDune = guestItems.data.items.find((i) => i.id === item1Id);
    assert.equal(guestDune.data.name, 'Dune');
    assert.equal('price' in guestDune.data, false);
    assert.equal('custom_secret_note' in guestDune.data, false);
    assert.deepEqual(guestDune.memberStatuses, []);
    assert.deepEqual(guestItems.data.summary.currencyFields, []);

    // Guest search oracle protection: searching hidden secret value returns 0 results!
    const guestOracle = await api(
      baseUrl,
      `/api/collections/${sharedColId}/items?q=SUPER_SECRET_VAULT_TOKEN_999`,
      { token: guestToken }
    );
    assert.equal(guestOracle.status, 200);
    assert.equal(guestOracle.data.items.length, 0);

    // Guest GET-only enforcement: all mutations return 403
    const guestPostItem = await api(baseUrl, `/api/collections/${sharedColId}/items`, {
      method: 'POST',
      token: guestToken,
      body: { data: { name: 'Hacked' } },
    });
    assert.equal(guestPostItem.status, 403);

    const guestPatchStatus = await api(
      baseUrl,
      `/api/collections/${sharedColId}/items/${item1Id}/status`,
      {
        method: 'PATCH',
        token: guestToken,
        body: { userId: userAId, statusLabelId: completedLabel.id },
      }
    );
    assert.equal(guestPatchStatus.status, 403);

    const guestDeleteItem = await api(
      baseUrl,
      `/api/collections/${sharedColId}/items/${item1Id}`,
      { method: 'DELETE', token: guestToken }
    );
    assert.equal(guestDeleteItem.status, 403);

    const guestExport = await api(baseUrl, `/api/collections/${sharedColId}/export-csv`, {
      token: guestToken,
    });
    assert.equal(guestExport.status, 403);

    // 8. In-Collection Search, Dynamic Filter, and Formula-Safe CSV Export
    const searchDune = await api(
      baseUrl,
      `/api/collections/${sharedColId}/items?q=herbert&filter_author=Frank%20Herbert`,
      { token: tokenA }
    );
    assert.equal(searchDune.status, 200);
    assert.equal(searchDune.data.items.length, 1);
    assert.equal(searchDune.data.items[0].id, item1Id);

    const csvRes = await api(baseUrl, `/api/collections/${sharedColId}/export-csv`, {
      token: tokenA,
    });
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.data.includes("'=FormulaTitle"), 'CSV neutralizes leading = formula');
    assert.ok(csvRes.data.includes('Completed Book (2026-12-13)'));

    // 9. Deleting item removes its uploaded local WebP file from disk
    const localFilePath = path.join(tempUploadsDir, uploadedUrl.replace(/^\/uploads\//, ''));
    assert.equal(fs.existsSync(localFilePath), true);

    const delItem = await api(baseUrl, `/api/collections/${sharedColId}/items/${item1Id}`, {
      method: 'DELETE',
      token: tokenA,
    });
    assert.equal(delItem.status, 200);
    assert.equal(fs.existsSync(localFilePath), false, 'Uploaded WebP file deleted on item delete');

    // 10. Logout invalidates session
    const logoutRes = await api(baseUrl, '/api/auth/logout', {
      method: 'POST',
      token: guestToken,
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await api(baseUrl, '/api/auth/me', { token: guestToken });
    assert.equal(afterLogout.status, 401);
  });
});
