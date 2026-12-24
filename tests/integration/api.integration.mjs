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
    // 1. Register User A (first user -> auto-approved admin) & User B (subsequent -> pending approval)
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
    assert.equal(regA.data.pendingApproval, false);
    assert.equal(regA.data.principal.isAdmin, true);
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
    assert.equal(regB.data.pendingApproval, true);
    assert.equal(regB.data.token, undefined);

    // Pending User B cannot sign in yet
    const pendingLoginB = await api(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { identifier: 'bob', password: 'password123' },
    });
    assert.equal(pendingLoginB.status, 403);
    assert.equal(pendingLoginB.data.code, 'ACCOUNT_PENDING');

    // Admin Alice sees 1 pending user in /api/auth/me and /api/admin/users, then approves Bob
    const meA = await api(baseUrl, '/api/auth/me', { token: tokenA });
    assert.equal(meA.status, 200);
    assert.equal(meA.data.pendingUsersCount, 1);

    const adminList = await api(baseUrl, '/api/admin/users', { token: tokenA });
    assert.equal(adminList.status, 200);
    assert.equal(adminList.data.counts.pending, 1);
    const bobRecord = adminList.data.users.find((u) => u.username === 'bob');
    assert.ok(bobRecord);
    const userBId = bobRecord.id;

    const approveB = await api(baseUrl, `/api/admin/users/${userBId}/approval`, {
      method: 'PATCH',
      token: tokenA,
      body: { status: 'approved' },
    });
    assert.equal(approveB.status, 200);
    assert.equal(approveB.data.user.approvalStatus, 'approved');

    // Now Bob can sign in and receives a non-admin user session
    const loginB = await api(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { identifier: 'bob', password: 'password123' },
    });
    assert.equal(loginB.status, 200);
    assert.equal(loginB.data.principal.isAdmin, false);
    const tokenB = loginB.data.token;

    // Non-admin Bob is rejected from admin endpoints
    const bobAdminTry = await api(baseUrl, '/api/admin/users', { token: tokenB });
    assert.equal(bobAdminTry.status, 403);

    // Verify login works with username or email
    const loginA = await api(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { identifier: 'alice', password: 'password123' },
    });
    assert.equal(loginA.status, 200);
    assert.equal(loginA.data.principal.username, 'alice');
    assert.equal(loginA.data.principal.isAdmin, true);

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

    // Bob immediately sees the Shared collection in GET /api/collections with default tab prefs
    const bobCols = await api(baseUrl, '/api/collections', { token: tokenB });
    assert.equal(bobCols.status, 200);
    assert.equal(bobCols.data.collections.length, 1);
    assert.equal(bobCols.data.collections[0].id, sharedColId);
    assert.equal(bobCols.data.collections[0].showInTabs, true);
    assert.equal(bobCols.data.collections[0].tabSortOrder, null);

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
    const item2Id = item2Res.data.item.id;

    // 6. 3rd-Member Auto Status Scaling: User C registers -> Admin approves -> joins via invite code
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
    assert.equal(regC.data.pendingApproval, true);

    const adminListAfterC = await api(baseUrl, '/api/admin/users', { token: tokenA });
    const charlieRecord = adminListAfterC.data.users.find((u) => u.username === 'charlie');
    assert.ok(charlieRecord);
    const userCId = charlieRecord.id;

    const approveC = await api(baseUrl, `/api/admin/users/${userCId}/approval`, {
      method: 'PATCH',
      token: tokenA,
      body: { status: 'approved' },
    });
    assert.equal(approveC.status, 200);

    const loginC = await api(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { identifier: 'charlie', password: 'password123' },
    });
    assert.equal(loginC.status, 200);
    const tokenC = loginC.data.token;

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

    // User A marks item2 as Reading Now and verifies unfiltered statusOverview even when filtering items
    const notReadLabel = bobEditSchema.data.collection.statusLabels.find(
      (l) => l.label === 'Not Read'
    );
    const readingNowLabel = bobEditSchema.data.collection.statusLabels.find(
      (l) => l.label === 'Reading Now'
    );
    assert.ok(notReadLabel);
    assert.ok(readingNowLabel);

    const patchStatusA = await api(
      baseUrl,
      `/api/collections/${sharedColId}/items/${item2Id}/status`,
      {
        method: 'PATCH',
        token: tokenA,
        body: {
          userId: userAId,
          statusLabelId: readingNowLabel.id,
        },
      }
    );
    assert.equal(patchStatusA.status, 200);

    const filteredOverviewRes = await api(
      baseUrl,
      `/api/collections/${sharedColId}/items?statusUserId=${userCId}&statusLabelId=${completedLabel.id}`,
      { token: tokenA }
    );
    assert.equal(filteredOverviewRes.status, 200);
    assert.equal(filteredOverviewRes.data.items.length, 1);
    assert.equal(filteredOverviewRes.data.items[0].id, item1Id);
    assert.equal(filteredOverviewRes.data.totalUnfiltered, 2);
    assert.ok(filteredOverviewRes.data.statusOverview);
    assert.equal(filteredOverviewRes.data.statusOverview.backlogLabelId, notReadLabel.id);
    assert.equal(filteredOverviewRes.data.statusOverview.inProgressLabelId, readingNowLabel.id);
    assert.equal(filteredOverviewRes.data.statusOverview.completedLabelId, completedLabel.id);

    const aliceOverview = filteredOverviewRes.data.statusOverview.members.find(
      (m) => m.userId === userAId
    );
    const charlieOverview = filteredOverviewRes.data.statusOverview.members.find(
      (m) => m.userId === userCId
    );
    assert.ok(aliceOverview);
    assert.ok(charlieOverview);
    assert.equal(aliceOverview.totalItems, 2);
    assert.equal(aliceOverview.countsByLabelId[readingNowLabel.id], 1);
    assert.equal(aliceOverview.countsByLabelId[notReadLabel.id], 1);
    assert.equal(aliceOverview.countsByLabelId[completedLabel.id], 0);
    assert.deepEqual(
      aliceOverview.inProgressItems.map((it) => it.id),
      [item2Id]
    );
    assert.equal(charlieOverview.totalItems, 2);
    assert.equal(charlieOverview.countsByLabelId[completedLabel.id], 1);
    assert.equal(charlieOverview.countsByLabelId[notReadLabel.id], 1);
    assert.deepEqual(charlieOverview.inProgressItems, []);

    // Untracked collection omits statusOverview completely
    const personalItemsRes = await api(baseUrl, `/api/collections/${personalColId}/items`, {
      token: tokenA,
    });
    assert.equal(personalItemsRes.status, 200);
    assert.equal('statusOverview' in personalItemsRes.data, false);

    // 6b. Per-User Navigation Tab Preferences (PUT /api/preferences/tabs)
    const unauthTabs = await api(baseUrl, '/api/preferences/tabs', {
      method: 'PUT',
      body: { tabs: [] },
    });
    assert.equal(unauthTabs.status, 401);

    const invalidTabsNonArray = await api(baseUrl, '/api/preferences/tabs', {
      method: 'PUT',
      token: tokenA,
      body: { tabs: 'invalid' },
    });
    assert.equal(invalidTabsNonArray.status, 400);

    const invalidTabsBadUuid = await api(baseUrl, '/api/preferences/tabs', {
      method: 'PUT',
      token: tokenA,
      body: { tabs: [{ collectionId: 'not-a-uuid', showInTabs: true, sortOrder: 0 }] },
    });
    assert.equal(invalidTabsBadUuid.status, 400);

    const invalidTabsDup = await api(baseUrl, '/api/preferences/tabs', {
      method: 'PUT',
      token: tokenA,
      body: {
        tabs: [
          { collectionId: sharedColId, showInTabs: true, sortOrder: 0 },
          { collectionId: sharedColId, showInTabs: false, sortOrder: 1 },
        ],
      },
    });
    assert.equal(invalidTabsDup.status, 400);

    const invalidTabsNegSort = await api(baseUrl, '/api/preferences/tabs', {
      method: 'PUT',
      token: tokenA,
      body: {
        tabs: [{ collectionId: sharedColId, showInTabs: true, sortOrder: -5 }],
      },
    });
    assert.equal(invalidTabsNegSort.status, 400);

    // Bob cannot save tab preferences for Alice's personal collection -> 403
    const bobForeignTabPref = await api(baseUrl, '/api/preferences/tabs', {
      method: 'PUT',
      token: tokenB,
      body: {
        tabs: [{ collectionId: personalColId, showInTabs: true, sortOrder: 0 }],
      },
    });
    assert.equal(bobForeignTabPref.status, 403);

    // Alice saves custom tab order & hides personalColId
    const aliceSaveTabs = await api(baseUrl, '/api/preferences/tabs', {
      method: 'PUT',
      token: tokenA,
      body: {
        tabs: [
          { collectionId: personalColId, showInTabs: false, sortOrder: 1 },
          { collectionId: sharedColId, showInTabs: true, sortOrder: 0 },
        ],
      },
    });
    assert.equal(aliceSaveTabs.status, 200);
    assert.deepEqual(aliceSaveTabs.data.tabs, [
      { collectionId: sharedColId, showInTabs: true, sortOrder: 0 },
      { collectionId: personalColId, showInTabs: false, sortOrder: 1 },
    ]);

    // Subsequent GET /api/collections reflects Alice's preferences while Bob's defaults remain unaffected
    const aliceColsAfterTabs = await api(baseUrl, '/api/collections', { token: tokenA });
    assert.equal(aliceColsAfterTabs.status, 200);
    const aliceSharedSummary = aliceColsAfterTabs.data.collections.find((c) => c.id === sharedColId);
    const alicePersonalSummary = aliceColsAfterTabs.data.collections.find((c) => c.id === personalColId);
    assert.equal(aliceSharedSummary.showInTabs, true);
    assert.equal(aliceSharedSummary.tabSortOrder, 0);
    assert.equal(alicePersonalSummary.showInTabs, false);
    assert.equal(alicePersonalSummary.tabSortOrder, 1);

    const bobColsAfterTabs = await api(baseUrl, '/api/collections', { token: tokenB });
    assert.equal(bobColsAfterTabs.status, 200);
    assert.equal(bobColsAfterTabs.data.collections[0].showInTabs, true);
    assert.equal(bobColsAfterTabs.data.collections[0].tabSortOrder, null);

    // 7. Named Guest Account & Privacy Enforcement (via unified /api/auth/login AND /api/auth/guest-login)
    const guestCollision = await api(baseUrl, '/api/guests', {
      method: 'POST',
      token: tokenA,
      body: {
        username: 'alice',
        displayName: 'Colliding Guest',
        password: 'guest-pin-42',
        collectionIds: [sharedColId],
      },
    });
    assert.equal(guestCollision.status, 409);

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

    // Shared read-only guest signs in directly via the unified /api/auth/login endpoint
    const unifiedGuestLogin = await api(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { identifier: 'guest_friend', password: 'guest-pin-42' },
    });
    assert.equal(unifiedGuestLogin.status, 200);
    assert.equal(unifiedGuestLogin.data.principal.type, 'guest');
    assert.equal(unifiedGuestLogin.data.principal.username, 'guest_friend');
    const guestToken = unifiedGuestLogin.data.token;

    // Legacy /api/auth/guest-login continues working too
    const legacyGuestLogin = await api(baseUrl, '/api/auth/guest-login', {
      method: 'POST',
      body: { username: 'guest_friend', password: 'guest-pin-42' },
    });
    assert.equal(legacyGuestLogin.status, 200);
    assert.equal(legacyGuestLogin.data.principal.type, 'guest');

    // Guest sees ONLY sharedColId with static tab defaults
    const guestCols = await api(baseUrl, '/api/collections', { token: guestToken });
    assert.equal(guestCols.status, 200);
    assert.equal(guestCols.data.collections.length, 1);
    assert.equal(guestCols.data.collections[0].id, sharedColId);
    assert.equal(guestCols.data.collections[0].showInTabs, true);
    assert.equal(guestCols.data.collections[0].tabSortOrder, null);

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
    assert.equal('statusOverview' in guestItems.data, false, 'Guest items response must completely omit statusOverview');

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

    const guestPutTabs = await api(baseUrl, '/api/preferences/tabs', {
      method: 'PUT',
      token: guestToken,
      body: { tabs: [{ collectionId: sharedColId, showInTabs: true, sortOrder: 0 }] },
    });
    assert.equal(guestPutTabs.status, 403);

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

    // 10. Admin password reset & revocation immediately invalidate user sessions
    const resetC = await api(baseUrl, `/api/admin/users/${userCId}/reset-password`, {
      method: 'POST',
      token: tokenA,
      body: { password: 'newpassword456' },
    });
    assert.equal(resetC.status, 200);
    const oldTokenC = await api(baseUrl, '/api/auth/me', { token: tokenC });
    assert.equal(oldTokenC.status, 401);

    const loginCNewPw = await api(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { identifier: 'charlie', password: 'newpassword456' },
    });
    assert.equal(loginCNewPw.status, 200);
    const freshTokenC = loginCNewPw.data.token;

    const rejectC = await api(baseUrl, `/api/admin/users/${userCId}/approval`, {
      method: 'PATCH',
      token: tokenA,
      body: { status: 'rejected' },
    });
    assert.equal(rejectC.status, 200);
    const revokedMeC = await api(baseUrl, '/api/auth/me', { token: freshTokenC });
    assert.equal(revokedMeC.status, 401);
    const rejectedLoginC = await api(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { identifier: 'charlie', password: 'newpassword456' },
    });
    assert.equal(rejectedLoginC.status, 403);
    assert.equal(rejectedLoginC.data.code, 'ACCOUNT_REJECTED');

    // 11. Logout invalidates session
    const logoutRes = await api(baseUrl, '/api/auth/logout', {
      method: 'POST',
      token: guestToken,
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await api(baseUrl, '/api/auth/me', { token: guestToken });
    assert.equal(afterLogout.status, 401);

    // 12. Self-service Profile Update (displayName, username, email) + uniqueness & guest collision checks
    const collideGuestProfile = await api(baseUrl, '/api/auth/profile', {
      method: 'PATCH',
      token: tokenB,
      body: { username: 'guest_friend' },
    });
    assert.equal(collideGuestProfile.status, 409);

    const collideUserProfile = await api(baseUrl, '/api/auth/profile', {
      method: 'PATCH',
      token: tokenB,
      body: { email: 'alice@example.com' },
    });
    assert.equal(collideUserProfile.status, 409);

    const updateProfileB = await api(baseUrl, '/api/auth/profile', {
      method: 'PATCH',
      token: tokenB,
      body: {
        displayName: 'Bobby Tables',
        username: 'bobby',
        email: 'bobby@example.com',
      },
    });
    assert.equal(updateProfileB.status, 200);
    assert.equal(updateProfileB.data.principal.displayName, 'Bobby Tables');
    assert.equal(updateProfileB.data.principal.username, 'bobby');
    assert.equal(updateProfileB.data.principal.email, 'bobby@example.com');

    // 13. Self-service Password Change keeps current session active and revokes other sessions
    const secondLoginB = await api(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { identifier: 'bobby@example.com', password: 'password123' },
    });
    assert.equal(secondLoginB.status, 200);
    const secondTokenB = secondLoginB.data.token;

    const wrongPwChange = await api(baseUrl, '/api/auth/password', {
      method: 'POST',
      token: tokenB,
      body: { currentPassword: 'wrong-password', newPassword: 'brandnewpassword' },
    });
    assert.equal(wrongPwChange.status, 401);

    const okPwChange = await api(baseUrl, '/api/auth/password', {
      method: 'POST',
      token: tokenB,
      body: { currentPassword: 'password123', newPassword: 'brandnewpassword' },
    });
    assert.equal(okPwChange.status, 200);

    // Current session (tokenB) remains valid while secondTokenB was signed out
    const meBStillActive = await api(baseUrl, '/api/auth/me', { token: tokenB });
    assert.equal(meBStillActive.status, 200);
    const meBSecondRevoked = await api(baseUrl, '/api/auth/me', { token: secondTokenB });
    assert.equal(meBSecondRevoked.status, 401);

    // 14. Danger Zone: Delete Account & All Owned Data (with last-admin guard & upload cleanup)
    // Alice is the last approved admin while Bobby is still an approved user -> blocked with 400
    const adminLastDeleteBlocked = await api(baseUrl, '/api/auth/account', {
      method: 'DELETE',
      token: tokenA,
      body: { password: 'password123' },
    });
    assert.equal(adminLastDeleteBlocked.status, 400);

    // Bobby creates a personal collection with an uploaded WebP cover AND adds an item to Alice's shared family collection
    const bobColRes = await api(baseUrl, '/api/collections', {
      method: 'POST',
      token: tokenB,
      body: {
        name: 'Bobby Personal Records',
        fields: [
          { fieldKey: 'name', catalogKey: 'name', label: 'Title', fieldType: 'text', isRequired: true, showOnCard: true, isFilterable: false, hiddenFromGuests: false },
          { fieldKey: 'cover', catalogKey: 'cover', label: 'Cover', fieldType: 'image', isRequired: false, showOnCard: true, isFilterable: false, hiddenFromGuests: false },
        ],
      },
    });
    assert.equal(bobColRes.status, 201);
    const bobColId = bobColRes.data.collection.id;

    const bobUpload = await api(baseUrl, `/api/uploads/${bobColId}`, {
      method: 'POST',
      token: tokenB,
      body: { dataUrl: TINY_PNG_DATA_URI },
    });
    assert.equal(bobUpload.status, 201);
    const bobUploadPath = path.join(tempUploadsDir, bobUpload.data.url.replace(/^\/uploads\//, ''));
    assert.equal(fs.existsSync(bobUploadPath), true);

    const bobSharedItem = await api(baseUrl, `/api/collections/${sharedColId}/items`, {
      method: 'POST',
      token: tokenB,
      body: { data: { name: 'Shared Contribution From Bobby', author: 'Bobby' } },
    });
    assert.equal(bobSharedItem.status, 201);

    // Wrong password rejected
    const badDeleteB = await api(baseUrl, '/api/auth/account', {
      method: 'DELETE',
      token: tokenB,
      body: { password: 'password123' }, // old password
    });
    assert.equal(badDeleteB.status, 401);

    // Valid password deletes Bobby, Bobby's collection, and Bobby's uploaded files on disk
    const deleteB = await api(baseUrl, '/api/auth/account', {
      method: 'DELETE',
      token: tokenB,
      body: { password: 'brandnewpassword' },
    });
    assert.equal(deleteB.status, 200);
    assert.equal(deleteB.data.deletedCollections, 1);
    assert.equal(fs.existsSync(bobUploadPath), false, 'Owned collection uploads removed on account deletion');

    // Bobby's session & login are gone
    const meBAfterDelete = await api(baseUrl, '/api/auth/me', { token: tokenB });
    assert.equal(meBAfterDelete.status, 401);
    const loginBAfterDelete = await api(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { identifier: 'bobby', password: 'brandnewpassword' },
    });
    assert.equal(loginBAfterDelete.status, 401);

    // Alice's shared family collection and Bobby's contributed item inside it survive cleanly
    const aliceSharedAfter = await api(baseUrl, `/api/collections/${sharedColId}/items`, {
      token: tokenA,
    });
    assert.equal(aliceSharedAfter.status, 200);
    assert.ok(
      aliceSharedAfter.data.items.some((i) => i.data.name === 'Shared Contribution From Bobby'),
      'Item added to another owner shared collection survives departing member deletion'
    );

    // 14. Volume-backed external cover caching: local-first delivery, fallback when missing,
    // Guest privacy on hidden image fields, and orphan cache cleanup on delete
    const cryptoMod = await import('node:crypto');
    const coverColRes = await api(baseUrl, '/api/collections', {
      method: 'POST',
      token: tokenA,
      body: {
        name: 'Cached Covers Test',
        fields: [
          { fieldKey: 'name', catalogKey: 'name', label: 'Title', fieldType: 'text', isRequired: true, showOnCard: true, isFilterable: false, hiddenFromGuests: false },
          { fieldKey: 'cover', catalogKey: 'cover', label: 'Cover', fieldType: 'image', isRequired: false, showOnCard: true, isFilterable: false, hiddenFromGuests: false },
          { fieldKey: 'secret_photo', catalogKey: null, label: 'Receipt Photo', fieldType: 'image', isRequired: false, showOnCard: false, isFilterable: false, hiddenFromGuests: true },
        ],
      },
    });
    assert.equal(coverColRes.status, 201);
    const coverColId = coverColRes.data.collection.id;

    const extCoverUrl = 'https://covers.example.invalid/book-cover-1.jpg';
    const extSecretUrl = 'https://covers.example.invalid/receipt-secret.jpg';
    const coverHash = cryptoMod.createHash('sha256').update(extCoverUrl, 'utf8').digest('hex').slice(0, 32);
    const secretHash = cryptoMod.createHash('sha256').update(extSecretUrl, 'utf8').digest('hex').slice(0, 32);

    // Pre-populate cached WebP files in the volume directory (simulating completed first download)
    const cacheDir = path.join(tempUploadsDir, coverColId, 'cache');
    fs.mkdirSync(cacheDir, { recursive: true });
    // Copy an existing valid WebP from Alice's earlier upload or write a minimal WebP header
    const minimalWebp = Buffer.from('524946461a000000574542505650384c0d0000002f00000010071011118888fe0700', 'hex');
    const cachedCoverPath = path.join(cacheDir, `${coverHash}.webp`);
    const cachedSecretPath = path.join(cacheDir, `${secretHash}.webp`);
    fs.writeFileSync(cachedCoverPath, minimalWebp);
    fs.writeFileSync(cachedSecretPath, minimalWebp);

    const cachedItem1 = await api(baseUrl, `/api/collections/${coverColId}/items`, {
      method: 'POST',
      token: tokenA,
      body: {
        data: {
          name: 'Cached Cover Book 1',
          cover: extCoverUrl,
          secret_photo: extSecretUrl,
        },
      },
    });
    assert.equal(cachedItem1.status, 201);
    assert.equal(cachedItem1.data.item.data.cover, extCoverUrl, 'Original external URL preserved in DB');
    assert.equal(
      cachedItem1.data.item.localImages?.cover,
      `/uploads/${coverColId}/cache/${coverHash}.webp`,
      'Local cached cover returned on item create'
    );

    // Serve cached cover directly from volume
    const servedCached = await fetch(`${baseUrl}/uploads/${coverColId}/cache/${coverHash}.webp`);
    assert.equal(servedCached.status, 200);
    assert.equal(servedCached.headers.get('content-type'), 'image/webp');

    // Invalid cache filename rejected (path traversal / non-hex)
    const badCacheReq = await fetch(`${baseUrl}/uploads/${coverColId}/cache/not-valid.webp`);
    assert.equal(badCacheReq.status, 400);

    // Guest access to this collection sees localImages.cover, NEVER localImages.secret_photo
    const coverGuestCreate = await api(baseUrl, '/api/guests', {
      method: 'POST',
      token: tokenA,
      body: {
        username: 'cover_guest',
        displayName: 'Cover Guest',
        password: 'guestpassword123',
        collectionIds: [coverColId],
      },
    });
    assert.equal(coverGuestCreate.status, 201);
    const coverGuestLogin = await api(baseUrl, '/api/auth/guest-login', {
      method: 'POST',
      body: { username: 'cover_guest', password: 'guestpassword123' },
    });
    assert.equal(coverGuestLogin.status, 200);
    const coverGuestItems = await api(baseUrl, `/api/collections/${coverColId}/items`, {
      token: coverGuestLogin.data.token,
    });
    assert.equal(coverGuestItems.status, 200);
    assert.equal(
      coverGuestItems.data.items[0].localImages?.cover,
      `/uploads/${coverColId}/cache/${coverHash}.webp`
    );
    assert.equal(
      coverGuestItems.data.items[0].localImages?.secret_photo,
      undefined,
      'Hidden image fields never appear in Guest localImages'
    );

    // Second item sharing the same external URL keeps cached file alive when first item is deleted
    const cachedItem2 = await api(baseUrl, `/api/collections/${coverColId}/items`, {
      method: 'POST',
      token: tokenA,
      body: {
        data: {
          name: 'Cached Cover Book 2',
          cover: extCoverUrl,
        },
      },
    });
    assert.equal(cachedItem2.status, 201);

    await api(baseUrl, `/api/collections/${coverColId}/items/${cachedItem1.data.item.id}`, {
      method: 'DELETE',
      token: tokenA,
    });
    assert.equal(fs.existsSync(cachedCoverPath), true, 'Shared cached cover kept while still referenced');
    assert.equal(fs.existsSync(cachedSecretPath), false, 'Unreferenced cached cover cleaned up on item delete');

    // When cached file is removed from volume, GET falls back to external URL (omits localImages.cover)
    fs.unlinkSync(cachedCoverPath);
    const fallbackList = await api(baseUrl, `/api/collections/${coverColId}/items`, {
      token: tokenA,
    });
    assert.equal(fallbackList.status, 200);
    assert.equal(fallbackList.data.items[0].data.cover, extCoverUrl);
    assert.equal(fallbackList.data.items[0].localImages?.cover, undefined);

    // 15. Script-Aware Default Sorting (Numbers -> Cyrillic -> Latin), Facet Collation & Guest Hidden-Field Sort-Oracle Protection
    const sortColRes = await api(baseUrl, '/api/collections', {
      method: 'POST',
      token: tokenA,
      body: {
        name: 'Script Sorting Books',
        fields: [
          { fieldKey: 'name', catalogKey: 'name', label: 'Title', fieldType: 'text', isRequired: true, showOnCard: true, isFilterable: false, hiddenFromGuests: false },
          { fieldKey: 'author', catalogKey: 'author', label: 'Author', fieldType: 'text', isRequired: false, showOnCard: true, isFilterable: true, hiddenFromGuests: false },
        ],
      },
    });
    assert.equal(sortColRes.status, 201);
    const sortColId = sortColRes.data.collection.id;

    const booksToSeed = [
      { name: 'Zebra Book', author: 'Magdalena' },
      { name: 'Alpha Book', author: 'Asi Wind' },
      { name: 'No Author Book' },
      { name: 'Second Title', author: 'Дмитрий' },
      { name: 'First Title', author: 'Дмитрий' },
      { name: 'Number Author Book', author: '2Pac' },
      { name: 'Metro Book', author: '«Метро» Автор' },
      { name: 'Belarus Author Book', author: 'Іван' },
    ];
    for (const bookData of booksToSeed) {
      const createdBook = await api(baseUrl, `/api/collections/${sortColId}/items`, {
        method: 'POST',
        token: tokenA,
        body: { data: bookData },
      });
      assert.equal(createdBook.status, 201);
    }

    // Default sort (no sortBy / sortDir) resolves to author ASC: Numbers -> Cyrillic -> Latin, secondary title ASC, empty last
    const defaultSorted = await api(baseUrl, `/api/collections/${sortColId}/items`, {
      token: tokenA,
    });
    assert.equal(defaultSorted.status, 200);
    assert.deepEqual(
      defaultSorted.data.items.map((it) => it.data.name),
      [
        'Number Author Book',
        'First Title',
        'Second Title',
        'Belarus Author Book',
        'Metro Book',
        'Alpha Book',
        'Zebra Book',
        'No Author Book',
      ]
    );
    assert.deepEqual(defaultSorted.data.facets.author, [
      '2Pac',
      'Дмитрий',
      'Іван',
      '«Метро» Автор',
      'Asi Wind',
      'Magdalena',
    ]);

    // Explicit author DESC keeps empty author last while reversing non-empty authors (and keeping secondary title ASC)
    const descSorted = await api(
      baseUrl,
      `/api/collections/${sortColId}/items?sortBy=author&sortDir=desc`,
      { token: tokenA }
    );
    assert.equal(descSorted.status, 200);
    assert.deepEqual(
      descSorted.data.items.map((it) => it.data.name),
      [
        'Zebra Book',
        'Alpha Book',
        'Metro Book',
        'Belarus Author Book',
        'First Title',
        'Second Title',
        'Number Author Book',
        'No Author Book',
      ]
    );

    // Mark author as hiddenFromGuests: true and verify Guest default & explicit sort NEVER sort by hidden author
    const hideAuthorRes = await api(baseUrl, `/api/collections/${sortColId}`, {
      method: 'PUT',
      token: tokenA,
      body: {
        fields: [
          { fieldKey: 'name', catalogKey: 'name', label: 'Title', fieldType: 'text', isRequired: true, showOnCard: true, isFilterable: false, hiddenFromGuests: false },
          { fieldKey: 'author', catalogKey: 'author', label: 'Author', fieldType: 'text', isRequired: false, showOnCard: true, isFilterable: true, hiddenFromGuests: true },
        ],
      },
    });
    assert.equal(hideAuthorRes.status, 200);

    const sortGuestCreate = await api(baseUrl, '/api/guests', {
      method: 'POST',
      token: tokenA,
      body: {
        username: 'sort_guest',
        displayName: 'Sort Guest',
        password: 'guestpassword123',
        collectionIds: [sortColId],
      },
    });
    assert.equal(sortGuestCreate.status, 201);
    const sortGuestLogin = await api(baseUrl, '/api/auth/guest-login', {
      method: 'POST',
      body: { username: 'sort_guest', password: 'guestpassword123' },
    });
    assert.equal(sortGuestLogin.status, 200);
    const sortGuestToken = sortGuestLogin.data.token;

    // Guest default sort resolves strictly from visibleFields -> name ASC (never hidden author)
    const guestDefaultSorted = await api(baseUrl, `/api/collections/${sortColId}/items`, {
      token: sortGuestToken,
    });
    assert.equal(guestDefaultSorted.status, 200);
    assert.equal('author' in guestDefaultSorted.data.facets, false);
    assert.equal(
      guestDefaultSorted.data.items.every((it) => !('author' in it.data)),
      true
    );
    assert.deepEqual(
      guestDefaultSorted.data.items.map((it) => it.data.name),
      [
        'Alpha Book',
        'Belarus Author Book',
        'First Title',
        'Metro Book',
        'No Author Book',
        'Number Author Book',
        'Second Title',
        'Zebra Book',
      ]
    );

    // Guest attempting ?sortBy=author&sortDir=asc MUST NOT sort by hidden author (no sort-oracle leak)
    const guestOracleSort = await api(
      baseUrl,
      `/api/collections/${sortColId}/items?sortBy=author&sortDir=asc`,
      { token: sortGuestToken }
    );
    assert.equal(guestOracleSort.status, 200);
    assert.notDeepEqual(
      guestOracleSort.data.items.map((it) => it.data.name),
      defaultSorted.data.items.map((it) => it.data.name),
      'Guest explicit ?sortBy=author must not leak hidden field ordering'
    );

    // 16. Creatable Select Facets for Genre & Language (even when isFilterable: false) + Guest Privacy
    const dynamicFacetColRes = await api(baseUrl, '/api/collections', {
      method: 'POST',
      token: tokenA,
      body: {
        name: 'Dynamic Select Facets Books',
        fields: [
          { fieldKey: 'name', catalogKey: 'name', label: 'Title', fieldType: 'text', isRequired: true, showOnCard: true, isFilterable: false, hiddenFromGuests: false },
          { fieldKey: 'author', catalogKey: 'author', label: 'Author', fieldType: 'text', isRequired: false, showOnCard: true, isFilterable: false, hiddenFromGuests: false },
          { fieldKey: 'genre', catalogKey: 'genre', label: 'Genre', fieldType: 'text', isRequired: false, showOnCard: true, isFilterable: false, hiddenFromGuests: false },
          { fieldKey: 'language', catalogKey: 'language', label: 'Language', fieldType: 'text', isRequired: false, showOnCard: true, isFilterable: false, hiddenFromGuests: true },
        ],
      },
    });
    assert.equal(dynamicFacetColRes.status, 201);
    const dynamicFacetColId = dynamicFacetColRes.data.collection.id;

    const dynamicSeedItems = [
      { name: 'Dune', author: 'Frank Herbert', genre: 'Sci-Fi', language: 'English' },
      { name: 'Метро 2033', author: 'Дмитрий Глуховский', genre: 'Фантастика', language: 'Русский' },
      { name: 'Neuromancer', author: 'William Gibson', genre: 'Sci-Fi', language: 'English' },
    ];
    for (const itemData of dynamicSeedItems) {
      const created = await api(baseUrl, `/api/collections/${dynamicFacetColId}/items`, {
        method: 'POST',
        token: tokenA,
        body: { data: itemData },
      });
      assert.equal(created.status, 201);
    }

    // Registered user receives populated facets.genre and facets.language even with isFilterable: false
    const ownerDynamicItems = await api(baseUrl, `/api/collections/${dynamicFacetColId}/items`, {
      token: tokenA,
    });
    assert.equal(ownerDynamicItems.status, 200);
    assert.deepEqual(ownerDynamicItems.data.facets.genre, ['Фантастика', 'Sci-Fi']);
    assert.deepEqual(ownerDynamicItems.data.facets.language, ['Русский', 'English']);
    assert.equal('author' in ownerDynamicItems.data.facets, false);

    // Guest sees visible genre facet & data, but MUST NOT see hiddenFromGuests language in facets or items[].data
    const facetGuestCreate = await api(baseUrl, '/api/guests', {
      method: 'POST',
      token: tokenA,
      body: {
        username: 'facet_guest',
        displayName: 'Facet Guest',
        password: 'guestpassword123',
        collectionIds: [dynamicFacetColId],
      },
    });
    assert.equal(facetGuestCreate.status, 201);
    const facetGuestLogin = await api(baseUrl, '/api/auth/guest-login', {
      method: 'POST',
      body: { username: 'facet_guest', password: 'guestpassword123' },
    });
    assert.equal(facetGuestLogin.status, 200);
    const facetGuestToken = facetGuestLogin.data.token;

    const guestDynamicItems = await api(baseUrl, `/api/collections/${dynamicFacetColId}/items`, {
      token: facetGuestToken,
    });
    assert.equal(guestDynamicItems.status, 200);
    assert.deepEqual(guestDynamicItems.data.facets.genre, ['Фантастика', 'Sci-Fi']);
    assert.equal('language' in guestDynamicItems.data.facets, false, 'Hidden language must be omitted from Guest facets');
    assert.equal(
      guestDynamicItems.data.items.every((it) => !('language' in it.data)),
      true,
      'Hidden language must be omitted from Guest items[].data'
    );

    // Also hide genre from guests and confirm Guest omits both genre and language from facets and items[].data
    const hideGenreRes = await api(baseUrl, `/api/collections/${dynamicFacetColId}`, {
      method: 'PUT',
      token: tokenA,
      body: {
        fields: [
          { fieldKey: 'name', catalogKey: 'name', label: 'Title', fieldType: 'text', isRequired: true, showOnCard: true, isFilterable: false, hiddenFromGuests: false },
          { fieldKey: 'author', catalogKey: 'author', label: 'Author', fieldType: 'text', isRequired: false, showOnCard: true, isFilterable: false, hiddenFromGuests: false },
          { fieldKey: 'genre', catalogKey: 'genre', label: 'Genre', fieldType: 'text', isRequired: false, showOnCard: true, isFilterable: false, hiddenFromGuests: true },
          { fieldKey: 'language', catalogKey: 'language', label: 'Language', fieldType: 'text', isRequired: false, showOnCard: true, isFilterable: false, hiddenFromGuests: true },
        ],
      },
    });
    assert.equal(hideGenreRes.status, 200);

    const guestHiddenBothItems = await api(baseUrl, `/api/collections/${dynamicFacetColId}/items`, {
      token: facetGuestToken,
    });
    assert.equal(guestHiddenBothItems.status, 200);
    assert.equal('genre' in guestHiddenBothItems.data.facets, false, 'Hidden genre must be omitted from Guest facets');
    assert.equal('language' in guestHiddenBothItems.data.facets, false, 'Hidden language must be omitted from Guest facets');
    assert.equal(
      guestHiddenBothItems.data.items.every((it) => !('genre' in it.data) && !('language' in it.data)),
      true,
      'Hidden genre and language must be omitted from Guest items[].data'
    );
  });
});


