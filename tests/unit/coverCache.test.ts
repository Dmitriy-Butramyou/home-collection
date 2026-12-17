import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  cacheExternalCoverNow,
  deleteCachedCoverByUrl,
  getCachedCoverTarget,
  getExistingCachedCoverUrl,
  resetCoverCacheStateForTests,
  validateExternalCoverUrlWithDns,
} from '../../src/lib/coverCache';

// Minimal valid 1x1 red PNG
const TINY_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

const COLLECTION_ID = '11111111-1111-4111-8111-111111111111';

describe('coverCache volume caching & SSRF protection', () => {
  let tempDir: string;
  let prevUploadsDir: string | undefined;

  beforeEach(() => {
    prevUploadsDir = process.env.UPLOADS_DIR;
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-cover-cache-unit-'));
    process.env.UPLOADS_DIR = tempDir;
    resetCoverCacheStateForTests();
  });

  afterEach(() => {
    if (prevUploadsDir === undefined) {
      delete process.env.UPLOADS_DIR;
    } else {
      process.env.UPLOADS_DIR = prevUploadsDir;
    }
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('computes deterministic confined cache paths for external URLs and rejects local/unsafe URLs', () => {
    const t1 = getCachedCoverTarget(COLLECTION_ID, 'https://covers.example.com/book-1.jpg');
    const t2 = getCachedCoverTarget(COLLECTION_ID, '  https://covers.example.com/book-1.jpg  ');
    assert.ok(t1);
    assert.ok(t2);
    assert.equal(t1.hash, t2.hash);
    assert.equal(t1.filename.length, 37); // 32 hex + .webp
    assert.ok(t1.localUrl.startsWith(`/uploads/${COLLECTION_ID}/cache/`));
    assert.ok(t1.filePath.startsWith(path.resolve(tempDir, COLLECTION_ID, 'cache') + path.sep));

    // Local upload paths, empty strings, and unsafe URLs return null
    assert.equal(
      getCachedCoverTarget(
        COLLECTION_ID,
        `/uploads/${COLLECTION_ID}/22222222-2222-4222-8222-222222222222.webp`
      ),
      null
    );
    assert.equal(getCachedCoverTarget(COLLECTION_ID, 'http://127.0.0.1/secret.png'), null);
    assert.equal(getCachedCoverTarget('not-a-uuid', 'https://covers.example.com/a.jpg'), null);
  });

  it('blocks SSRF targets including private IPs, metadata endpoints, and DNS resolving to private IPs', async () => {
    await assert.rejects(() => validateExternalCoverUrlWithDns('http://localhost/cover.jpg'));
    await assert.rejects(() => validateExternalCoverUrlWithDns('http://127.0.0.1/cover.jpg'));
    await assert.rejects(() => validateExternalCoverUrlWithDns('http://10.0.0.5/cover.jpg'));
    await assert.rejects(() =>
      validateExternalCoverUrlWithDns('http://169.254.169.254/latest/meta-data/')
    );
    await assert.rejects(() => validateExternalCoverUrlWithDns('http://[::1]/cover.jpg'));

    // Hostname looks public, but DNS resolves to RFC1918 private IP
    await assert.rejects(
      () =>
        validateExternalCoverUrlWithDns('https://rebind.example.com/cover.jpg', {
          dnsLookup: async () => [{ address: '192.168.1.10' }],
        }),
      /private or reserved IP/i
    );

    // Public DNS resolution succeeds
    const okUrl = await validateExternalCoverUrlWithDns('https://cdn.example.com/cover.jpg', {
      dnsLookup: async () => [{ address: '93.184.216.34' }],
    });
    assert.equal(okUrl, 'https://cdn.example.com/cover.jpg');
  });

  it('downloads an external image, converts to WebP in volume, serves local-first, deduplicates, and cleans up', async () => {
    let hitCount = 0;
    const server = http.createServer((req, res) => {
      if (req.url === '/cover.png') {
        hitCount += 1;
        res.writeHead(200, { 'Content-Type': 'image/png' });
        res.end(TINY_PNG_BUFFER);
        return;
      }
      if (req.url === '/redirect-ok') {
        res.writeHead(302, { Location: '/cover.png' });
        res.end();
        return;
      }
      if (req.url === '/not-an-image') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><body>not an image</body></html>');
        return;
      }
      if (req.url === '/too-large') {
        res.writeHead(200, { 'Content-Type': 'image/png' });
        res.end(Buffer.alloc(2048, 0));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const coverUrl = `${baseUrl}/cover.png`;

      // Initially not cached locally
      assert.equal(
        await getExistingCachedCoverUrl(COLLECTION_ID, coverUrl, { _allowPrivateHostsForTest: true }),
        null
      );

      // Concurrent downloads are deduplicated to a single upstream fetch
      const [local1, local2] = await Promise.all([
        cacheExternalCoverNow(COLLECTION_ID, coverUrl, { _allowPrivateHostsForTest: true }),
        cacheExternalCoverNow(COLLECTION_ID, coverUrl, { _allowPrivateHostsForTest: true }),
      ]);
      assert.ok(local1);
      assert.equal(local1, local2);
      assert.equal(hitCount, 1);

      // Subsequent lookup finds cached WebP on disk without fetching again
      const existing = await getExistingCachedCoverUrl(COLLECTION_ID, coverUrl, {
        _allowPrivateHostsForTest: true,
      });
      assert.equal(existing, local1);

      const target = getCachedCoverTarget(COLLECTION_ID, coverUrl, {
        _allowPrivateHostsForTest: true,
      });
      assert.ok(target);
      const diskBytes = fs.readFileSync(target.filePath);
      assert.equal(diskBytes.subarray(0, 4).toString('ascii'), 'RIFF');
      assert.equal(diskBytes.subarray(8, 12).toString('ascii'), 'WEBP');

      // Redirect to valid image succeeds
      const redirectedLocal = await cacheExternalCoverNow(
        COLLECTION_ID,
        `${baseUrl}/redirect-ok`,
        { _allowPrivateHostsForTest: true }
      );
      assert.ok(redirectedLocal);

      // Non-image HTML response is rejected and returns null (fallback to external link)
      const htmlRes = await cacheExternalCoverNow(COLLECTION_ID, `${baseUrl}/not-an-image`, {
        _allowPrivateHostsForTest: true,
      });
      assert.equal(htmlRes, null);

      // Oversized payload is rejected when exceeding maxBytes
      const largeRes = await cacheExternalCoverNow(COLLECTION_ID, `${baseUrl}/too-large`, {
        _allowPrivateHostsForTest: true,
        maxBytes: 512,
      });
      assert.equal(largeRes, null);

      // Deleting cached cover removes file so lookup falls back to null
      await deleteCachedCoverByUrl(COLLECTION_ID, coverUrl, { _allowPrivateHostsForTest: true });
      assert.equal(
        await getExistingCachedCoverUrl(COLLECTION_ID, coverUrl, { _allowPrivateHostsForTest: true }),
        null
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
