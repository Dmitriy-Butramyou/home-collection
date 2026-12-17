import crypto from 'crypto';
import net from 'net';
import path from 'path';

// ================= CRYPTOGRAPHIC PASSWORD / PIN HASHING =================

const PBKDF2_V2_ITERATIONS = 210_000;
const PBKDF2_LEGACY_ITERATIONS = 10_000;
const PBKDF2_KEYLEN = 64;
const PBKDF2_DIGEST = 'sha512';

/**
 * Hash a password or PIN using PBKDF2-HMAC-SHA512 with 210,000 iterations (OWASP recommended)
 * and a unique 16-byte random salt.
 */
export function hashPin(pin: string, salt?: string): string {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto
    .pbkdf2Sync(pin.trim(), actualSalt, PBKDF2_V2_ITERATIONS, PBKDF2_KEYLEN, PBKDF2_DIGEST)
    .toString('hex');
  return `pbkdf2_v2:${PBKDF2_V2_ITERATIONS}:${actualSalt}:${derivedKey}`;
}

export const hashPassword = hashPin;

function timingSafeHexEqual(hexA: string, hexB: string): boolean {
  if (!/^[0-9a-f]+$/i.test(hexA) || !/^[0-9a-f]+$/i.test(hexB)) {
    return false;
  }
  if (hexA.length !== hexB.length || hexA.length % 2 !== 0) {
    return false;
  }
  const bufA = Buffer.from(hexA, 'hex');
  const bufB = Buffer.from(hexB, 'hex');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export interface PinVerifyResult {
  valid: boolean;
  needsRehash: boolean;
}

/**
 * Verify a password/PIN against stored hash (supports pbkdf2_v2 and legacy 10k pbkdf2).
 * Safely guards against malformed hashes or mismatched lengths before timingSafeEqual.
 */
export function verifyPinWithStatus(pin: string, storedHash: string): PinVerifyResult {
  if (!pin || typeof pin !== 'string' || !storedHash || typeof storedHash !== 'string') {
    return { valid: false, needsRehash: false };
  }

  const trimmedPin = pin.trim();
  if (!trimmedPin) {
    return { valid: false, needsRehash: false };
  }

  // Format v2: pbkdf2_v2:<iterations>:<salt>:<hex>
  if (storedHash.startsWith('pbkdf2_v2:')) {
    const parts = storedHash.split(':');
    if (parts.length !== 4) return { valid: false, needsRehash: false };
    const [, iterStr, salt, originalKey] = parts;
    const iterations = Number(iterStr);
    if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 2_000_000 || !salt || !originalKey) {
      return { valid: false, needsRehash: false };
    }
    const derivedKey = crypto
      .pbkdf2Sync(trimmedPin, salt, iterations, PBKDF2_KEYLEN, PBKDF2_DIGEST)
      .toString('hex');
    const valid = timingSafeHexEqual(derivedKey, originalKey);
    return { valid, needsRehash: valid && iterations < PBKDF2_V2_ITERATIONS };
  }

  // Legacy format: pbkdf2:<salt>:<hex> (10,000 iterations)
  if (storedHash.startsWith('pbkdf2:')) {
    const parts = storedHash.split(':');
    if (parts.length !== 3) return { valid: false, needsRehash: false };
    const [, salt, originalKey] = parts;
    if (!salt || !originalKey) return { valid: false, needsRehash: false };
    const derivedKey = crypto
      .pbkdf2Sync(trimmedPin, salt, PBKDF2_LEGACY_ITERATIONS, PBKDF2_KEYLEN, PBKDF2_DIGEST)
      .toString('hex');
    const valid = timingSafeHexEqual(derivedKey, originalKey);
    return { valid, needsRehash: valid };
  }

  return { valid: false, needsRehash: false };
}

export const verifyPasswordWithStatus = verifyPinWithStatus;

export function verifyPin(pin: string, storedHash: string): boolean {
  return verifyPinWithStatus(pin, storedHash).valid;
}

export const verifyPassword = verifyPin;

/**
 * Generate a cryptographically random numeric PIN of the given length (default 6 digits).
 */
export function generateRandomPin(digits = 6): string {
  const max = Math.pow(10, digits);
  const num = crypto.randomInt(0, max);
  return String(num).padStart(digits, '0');
}

/**
 * Generate an opaque random bearer session token (64 hex chars / 256 bits).
 */
export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Hash a raw bearer session token with SHA-256 before storing or querying in PostgreSQL.
 */
export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * Generate a cryptographically random URL-safe family invite code.
 */
export function generateInviteCode(): string {
  return crypto.randomBytes(9).toString('base64url');
}

// ================= RATE LIMITING =================

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

export interface RateLimiter {
  check(key: string): { allowed: boolean; remaining: number; retryAfterSeconds: number };
  record(key: string): { allowed: boolean; remaining: number; retryAfterSeconds: number };
  reset(key: string): void;
}

export function createRateLimiter(options: { windowMs: number; maxAttempts: number; maxEntries?: number }): RateLimiter {
  const { windowMs, maxAttempts, maxEntries = 5000 } = options;
  const store = new Map<string, RateLimitEntry>();

  const prune = (now: number) => {
    if (store.size <= maxEntries) return;
    for (const [k, entry] of store.entries()) {
      if (entry.resetAt <= now) {
        store.delete(k);
      }
    }
    // If still too large, evict oldest entries
    if (store.size > maxEntries) {
      const toRemove = store.size - Math.floor(maxEntries * 0.8);
      let removed = 0;
      for (const k of store.keys()) {
        store.delete(k);
        removed++;
        if (removed >= toRemove) break;
      }
    }
  };

  const getValidEntry = (key: string, now: number): RateLimitEntry | undefined => {
    const entry = store.get(key);
    if (!entry) return undefined;
    if (entry.resetAt <= now) {
      store.delete(key);
      return undefined;
    }
    return entry;
  };

  return {
    check(key: string) {
      const now = Date.now();
      const entry = getValidEntry(key, now);
      if (!entry) {
        return { allowed: true, remaining: maxAttempts, retryAfterSeconds: 0 };
      }
      const allowed = entry.count < maxAttempts;
      return {
        allowed,
        remaining: Math.max(0, maxAttempts - entry.count),
        retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
      };
    },
    record(key: string) {
      const now = Date.now();
      prune(now);
      let entry = getValidEntry(key, now);
      if (!entry) {
        entry = { count: 0, resetAt: now + windowMs };
        store.set(key, entry);
      }
      entry.count += 1;
      const allowed = entry.count <= maxAttempts;
      return {
        allowed,
        remaining: Math.max(0, maxAttempts - entry.count),
        retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
      };
    },
    reset(key: string) {
      store.delete(key);
    },
  };
}

// ================= URL & DATA URI VALIDATION =================

const SAFE_DATA_IMAGE_REGEX = /^data:image\/(jpeg|jpg|png|webp|gif|avif);base64,([A-Za-z0-9+/=\s]+)$/i;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'instance-data',
]);

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    result = ((result << 8) | n) >>> 0;
  }
  return result;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const cleaned = ip.trim().toLowerCase();
  const ipVersion = net.isIP(cleaned);
  if (ipVersion === 0) return true;

  if (ipVersion === 4) {
    const val = ipv4ToInt(cleaned);
    if (val === null) return true;
    const a = (val >>> 24) & 0xff;
    const b = (val >>> 16) & 0xff;
    const c = (val >>> 8) & 0xff;

    if (a === 0) return true;
    if (a === 10) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
    if (a === 192 && b === 168) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 198 && b === 51 && c === 100) return true;
    if (a === 203 && b === 0 && c === 113) return true;
    if (a >= 224) return true;

    return false;
  }

  const withoutZone = cleaned.split('%')[0];
  if (withoutZone === '::' || withoutZone === '::1') return true;

  if (withoutZone.startsWith('::ffff:')) {
    const mapped = withoutZone.slice(7);
    if (net.isIPv4(mapped)) {
      return isPrivateOrReservedIp(mapped);
    }
    const hexParts = mapped.split(':');
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (!isNaN(hi) && !isNaN(lo)) {
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateOrReservedIp(ipv4);
      }
    }
    return true;
  }

  if (/^f[cd][0-9a-f]{2}:/.test(withoutZone)) return true;
  if (/^fe[89ab][0-9a-f]:/.test(withoutZone)) return true;
  if (/^ff[0-9a-f]{2}:/.test(withoutZone)) return true;
  if (withoutZone.startsWith('2001:db8:') || withoutZone.startsWith('100::')) return true;

  return false;
}

const SAFE_LOCAL_UPLOAD_PATH_REGEX =
  /^\/uploads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/i;

/**
 * Synchronous syntactic check for cover/image URLs stored in DB.
 * Allows empty string, local `/uploads/<uuid>/<uuid>.webp`, or external `http(s)://` URLs.
 * Rejects `javascript:`, `file:`, `data:text/html`, credentials in URL, and internal hosts.
 */
export function isSafeCoverUrl(
  rawUrl: string,
  options: { allowDataImage?: boolean; allowLocalUploadPath?: boolean } = {}
): boolean {
  const { allowDataImage = false, allowLocalUploadPath = true } = options;
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return true; // Empty means "no cover"

  if (allowLocalUploadPath && SAFE_LOCAL_UPLOAD_PATH_REGEX.test(trimmed)) {
    return true;
  }

  if (allowDataImage && SAFE_DATA_IMAGE_REGEX.test(trimmed)) {
    return true;
  }

  const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  // Disallow embedded credentials
  if (parsed.username || parsed.password) {
    return false;
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) return false;

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    return false;
  }

  // If hostname is a literal IP, block private/reserved ranges immediately
  if (net.isIP(hostname) !== 0 && isPrivateOrReservedIp(hostname)) {
    return false;
  }

  return true;
}

/**
 * Normalize and validate an external HTTP(S) cover URL.
 * Returns the normalized URL string (with `https:` prepended for protocol-relative URLs),
 * or null if empty, a local `/uploads/...` path, a `data:` URI, or an unsafe/blocked URL.
 */
export function normalizeExternalCoverUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (!isSafeCoverUrl(trimmed, { allowDataImage: false, allowLocalUploadPath: false })) {
    return null;
  }
  return trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
}

/**
 * Decode a validated base64 data:image/* URI into a Buffer with strict size limits.
 */
export function decodeSafeDataImageUri(rawUrl: string, maxBytes = 10 * 1024 * 1024): Buffer | null {
  const match = rawUrl.trim().match(SAFE_DATA_IMAGE_REGEX);
  if (!match) return null;

  const base64Data = match[2].replace(/\s+/g, '');
  const estimatedBytes = Math.ceil((base64Data.length * 3) / 4);
  if (estimatedBytes > maxBytes) {
    throw new Error(`Uploaded image exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`);
  }

  const buf = Buffer.from(base64Data, 'base64');
  if (buf.length === 0 || buf.length > maxBytes) {
    throw new Error('Decoded image data is empty or exceeds size limit.');
  }
  return buf;
}

// ================= PATH CONFINEMENT, UUID & CSV SANITIZATION =================

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_MEDIA_ID_REGEX = /^[A-Za-z0-9_-]{1,128}$/;
const SAFE_MEDIA_FILENAME_REGEX = /^[A-Za-z0-9_-]{1,128}\.webp$/;
const SAFE_CACHE_FILENAME_REGEX = /^[0-9a-f]{32}\.webp$/;

export function isUuid(value: string): boolean {
  return typeof value === 'string' && UUID_REGEX.test(value);
}

export function isSafeMediaId(id: string): boolean {
  return typeof id === 'string' && SAFE_MEDIA_ID_REGEX.test(id);
}

export function isSafeMediaFilename(filename: string): boolean {
  return typeof filename === 'string' && SAFE_MEDIA_FILENAME_REGEX.test(filename);
}

export function isSafeCacheFilename(filename: string): boolean {
  return typeof filename === 'string' && SAFE_CACHE_FILENAME_REGEX.test(filename);
}

/**
 * Resolve a path safely inside `baseDir`, returning null if path traversal is attempted.
 */
export function resolveConfinedPath(baseDir: string, ...segments: string[]): string | null {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, ...segments);
  if (resolvedTarget === resolvedBase || !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

/**
 * RFC 4180 CSV cell escaping with formula-injection neutralization (CWE-1236).
 */
export function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  let str = String(val);
  // Neutralize spreadsheet formula triggers (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
