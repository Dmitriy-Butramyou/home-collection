import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import path from 'path';
import {
  createRateLimiter,
  escapeCsvCell,
  generateInviteCode,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  isSafeCacheFilename,
  isSafeCoverUrl,
  isSafeMediaFilename,
  normalizeExternalCoverUrl,
  resolveConfinedPath,
  verifyPassword,
  verifyPasswordWithStatus,
} from '../../src/lib/security';

describe('security helpers', () => {
  it('hashes and verifies passwords with pbkdf2_v2 and flags legacy hashes for rehash', () => {
    const hash = hashPassword('MySecurePass!123');
    assert.ok(hash.startsWith('pbkdf2_v2:210000:'));
    assert.equal(verifyPassword('MySecurePass!123', hash), true);
    assert.equal(verifyPassword('wrong-pass', hash), false);

    const status = verifyPasswordWithStatus('MySecurePass!123', hash);
    assert.equal(status.valid, true);
    assert.equal(status.needsRehash, false);

    // Legacy 10k format
    const salt = '0123456789abcdef0123456789abcdef';
    const derived = crypto.pbkdf2Sync('legacy123', salt, 10_000, 64, 'sha512').toString('hex');
    const legacyHash = `pbkdf2:${salt}:${derived}`;
    const legacyStatus = verifyPasswordWithStatus('legacy123', legacyHash);
    assert.equal(legacyStatus.valid, true);
    assert.equal(legacyStatus.needsRehash, true);

    // Malformed hashes never throw
    assert.equal(verifyPassword('abc', 'pbkdf2_v2:notanumber:salt:zz'), false);
    assert.equal(verifyPassword('abc', ''), false);
  });

  it('generates opaque session tokens, SHA-256 token hashes, and URL-safe invite codes', () => {
    const t1 = generateSessionToken();
    const t2 = generateSessionToken();
    assert.equal(t1.length, 64);
    assert.notEqual(t1, t2);

    const h1 = hashSessionToken(t1);
    assert.equal(h1.length, 64);
    assert.notEqual(h1, t1);
    assert.equal(h1, hashSessionToken(t1));

    const code = generateInviteCode();
    assert.ok(/^[A-Za-z0-9_-]{10,32}$/.test(code));
  });

  it('enforces rate limiter windows and resets cleanly', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, maxAttempts: 2 });
    assert.equal(limiter.check('ip:1').allowed, true);
    assert.equal(limiter.record('ip:1').allowed, true);
    assert.equal(limiter.record('ip:1').allowed, true);
    assert.equal(limiter.check('ip:1').allowed, false);
    assert.equal(limiter.record('ip:1').allowed, false);

    limiter.reset('ip:1');
    assert.equal(limiter.check('ip:1').allowed, true);
  });

  it('validates cover URLs safely while allowing local /uploads/<uuid>/<uuid>.webp', () => {
    assert.equal(isSafeCoverUrl(''), true);
    assert.equal(isSafeCoverUrl('https://images.example.com/book.jpg'), true);
    assert.equal(
      isSafeCoverUrl(
        '/uploads/11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222.webp'
      ),
      true
    );

    // Unsafe URLs rejected
    assert.equal(isSafeCoverUrl('javascript:alert(1)'), false);
    assert.equal(isSafeCoverUrl('file:///etc/passwd'), false);
    assert.equal(isSafeCoverUrl('data:text/html,<script>alert(1)</script>'), false);
    assert.equal(isSafeCoverUrl('https://user:pass@example.com/a.jpg'), false);
    assert.equal(isSafeCoverUrl('http://localhost:3000/a.jpg'), false);
    assert.equal(isSafeCoverUrl('http://127.0.0.1/a.jpg'), false);
    assert.equal(isSafeCoverUrl('http://169.254.169.254/latest/meta-data/'), false);
    assert.equal(isSafeCoverUrl('http://[::1]/a.jpg'), false);
    assert.equal(isSafeCoverUrl('/uploads/../etc/passwd'), false);
  });

  it('confines upload paths strictly within baseDir', () => {
    const base = '/tmp/test-uploads';
    assert.equal(
      resolveConfinedPath(base, 'col-1', 'file.webp'),
      path.resolve(base, 'col-1', 'file.webp')
    );
    assert.equal(resolveConfinedPath(base, '..', 'secret.txt'), null);
    assert.equal(resolveConfinedPath(base, 'col-1', '../../etc/passwd'), null);
    assert.equal(resolveConfinedPath(base, ''), null);

    assert.equal(isSafeMediaFilename('abc-123_def.webp'), true);
    assert.equal(isSafeMediaFilename('../evil.webp'), false);
    assert.equal(isSafeMediaFilename('image.png'), false);

    assert.equal(isSafeCacheFilename('0123456789abcdef0123456789abcdef.webp'), true);
    assert.equal(isSafeCacheFilename('0123456789abcdef.webp'), false);
    assert.equal(isSafeCacheFilename('../0123456789abcdef0123456789abcdef.webp'), false);

    assert.equal(
      normalizeExternalCoverUrl('  //cdn.example.com/cover.jpg  '),
      'https://cdn.example.com/cover.jpg'
    );
    assert.equal(
      normalizeExternalCoverUrl('/uploads/11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222.webp'),
      null
    );
    assert.equal(normalizeExternalCoverUrl('http://127.0.0.1/a.jpg'), null);
  });

  it('neutralizes CSV formula injection and escapes commas/quotes', () => {
    assert.equal(escapeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
    assert.equal(escapeCsvCell('+SUM(A1:A2)'), `'+SUM(A1:A2)`);
    assert.equal(escapeCsvCell('-1+1'), `'-1+1`);
    assert.equal(escapeCsvCell('@evil'), `'@evil`);
    assert.equal(escapeCsvCell('Hello, "World"'), '"Hello, ""World"""');
    assert.equal(escapeCsvCell(null), '');
  });
});
