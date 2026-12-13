import crypto from 'crypto';
import dns from 'dns';
import net from 'net';
import path from 'path';

// ================= CRYPTOGRAPHIC PIN / PASSWORD HASHING =================

const PBKDF2_V2_ITERATIONS = 210_000;
const PBKDF2_LEGACY_ITERATIONS = 10_000;
const PBKDF2_KEYLEN = 64;
const PBKDF2_DIGEST = 'sha512';

/**
 * Hash a PIN or password using PBKDF2-HMAC-SHA512 with 210,000 iterations (OWASP recommended)
 * and a unique 16-byte random salt.
 */
export function hashPin(pin: string, salt?: string): string {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto
    .pbkdf2Sync(pin.trim(), actualSalt, PBKDF2_V2_ITERATIONS, PBKDF2_KEYLEN, PBKDF2_DIGEST)
    .toString('hex');
  return `pbkdf2_v2:${PBKDF2_V2_ITERATIONS}:${actualSalt}:${derivedKey}`;
}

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
 * Verify a PIN/password against stored hash (supports pbkdf2_v2 and legacy 10k pbkdf2).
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

export function verifyPin(pin: string, storedHash: string): boolean {
  return verifyPinWithStatus(pin, storedHash).valid;
}

/**
 * Generate a cryptographically random numeric PIN of the given length (default 6 digits).
 */
export function generateRandomPin(digits = 6): string {
  const max = Math.pow(10, digits);
  const num = crypto.randomInt(0, max);
  return String(num).padStart(digits, '0');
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

// ================= URL VALIDATION & SSRF PROTECTION =================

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

    // 0.0.0.0/8 ("this network")
    if (a === 0) return true;
    // 10.0.0.0/8 (RFC1918 private)
    if (a === 10) return true;
    // 100.64.0.0/10 (CGNAT / RFC6598)
    if (a === 100 && b >= 64 && b <= 127) return true;
    // 127.0.0.0/8 (loopback)
    if (a === 127) return true;
    // 169.254.0.0/16 (link-local & cloud metadata 169.254.169.254)
    if (a === 169 && b === 254) return true;
    // 172.16.0.0/12 (RFC1918 private)
    if (a === 172 && b >= 16 && b <= 31) return true;
    // 192.0.0.0/24, 192.0.2.0/24 (IETF / TEST-NET-1)
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
    // 192.168.0.0/16 (RFC1918 private)
    if (a === 192 && b === 168) return true;
    // 198.18.0.0/15 (benchmarking)
    if (a === 198 && (b === 18 || b === 19)) return true;
    // 198.51.100.0/24 (TEST-NET-2)
    if (a === 198 && b === 51 && c === 100) return true;
    // 203.0.113.0/24 (TEST-NET-3)
    if (a === 203 && b === 0 && c === 113) return true;
    // 224.0.0.0/4 (multicast) and 240.0.0.0/4 (reserved / broadcast)
    if (a >= 224) return true;

    return false;
  }

  // IPv6 checks
  const withoutZone = cleaned.split('%')[0];
  if (withoutZone === '::' || withoutZone === '::1') return true;

  // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (withoutZone.startsWith('::ffff:')) {
    const mapped = withoutZone.slice(7);
    if (net.isIPv4(mapped)) {
      return isPrivateOrReservedIp(mapped);
    }
    // Hex form ::ffff:xxxx:yyyy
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

  // Unique local addresses fc00::/7 (fc.. or fd..)
  if (/^f[cd][0-9a-f]{2}:/.test(withoutZone)) return true;
  // Link-local fe80::/10 (fe80..febf)
  if (/^fe[89ab][0-9a-f]:/.test(withoutZone)) return true;
  // Multicast ff00::/8
  if (/^ff[0-9a-f]{2}:/.test(withoutZone)) return true;
  // IPv4-compatible / 6to4 / Teredo / discard / doc ranges
  if (withoutZone.startsWith('2001:db8:') || withoutZone.startsWith('100::')) return true;

  return false;
}

const SAFE_LOCAL_MEDIA_PATH_REGEX = /^\/media\/(books|vinyls|games)\/[A-Za-z0-9_-]{1,128}\.webp$/;

/**
 * Synchronous syntactic check for cover URLs stored in DB or used for redirects.
 * Rejects javascript:, file:, data:text/html, credentials in URL, and obvious internal hosts.
 */
export function isSafeCoverUrl(
  rawUrl: string,
  options: { allowDataImage?: boolean; allowLocalMediaPath?: boolean } = {}
): boolean {
  const { allowDataImage = false, allowLocalMediaPath = true } = options;
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return true; // Empty means "no cover"

  if (allowLocalMediaPath && SAFE_LOCAL_MEDIA_PATH_REGEX.test(trimmed)) {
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
 * Async SSRF-safe validation: verifies URL syntax, protocol, hostname, AND resolves DNS
 * to guarantee every returned IP is publicly routable.
 */
export async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  const trimmed = (rawUrl || '').trim();
  const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;

  if (!isSafeCoverUrl(normalized, { allowDataImage: false, allowLocalMediaPath: false })) {
    throw new Error('URL is not an allowed external HTTP(S) address.');
  }

  const parsed = new URL(normalized);
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('Refused to fetch private or reserved IP address.');
    }
    return parsed;
  }

  const addresses = await dns.promises.lookup(hostname, { all: true, verbatim: true });
  if (!addresses || addresses.length === 0) {
    throw new Error('Could not resolve external hostname.');
  }

  for (const addr of addresses) {
    if (isPrivateOrReservedIp(addr.address)) {
      throw new Error(`Refused to fetch URL resolving to private/reserved IP (${addr.address}).`);
    }
  }

  return parsed;
}

/**
 * Decode a validated base64 data:image/* URI into a Buffer with strict size limits.
 */
export function decodeSafeDataImageUri(rawUrl: string, maxBytes = 10 * 1024 * 1024): Buffer | null {
  const match = rawUrl.trim().match(SAFE_DATA_IMAGE_REGEX);
  if (!match) return null;

  const base64Data = match[2].replace(/\s+/g, '');
  // Estimate decoded size before allocating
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

/**
 * SSRF-safe image fetcher with manual redirect validation and strict body size cap.
 */
export async function fetchSafeExternalImage(
  rawUrl: string,
  options: { timeoutMs?: number; maxBytes?: number; maxRedirects?: number } = {}
): Promise<Buffer> {
  const { timeoutMs = 10_000, maxBytes = 10 * 1024 * 1024, maxRedirects = 3 } = options;
  const trimmed = (rawUrl || '').trim();

  // Support safe inline uploaded data:image/* URIs directly without network fetch
  if (trimmed.startsWith('data:')) {
    const decoded = decodeSafeDataImageUri(trimmed, maxBytes);
    if (!decoded) {
      throw new Error('Unsupported or unsafe data URI format.');
    }
    return decoded;
  }

  let currentUrl = (await assertSafeExternalUrl(trimmed)).toString();

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await fetch(currentUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'image/webp,image/avif,image/apng,image/*,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        throw new Error(`HTTP ${res.status} redirect without Location header`);
      }
      if (hop === maxRedirects) {
        throw new Error('Too many redirects while fetching external image.');
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = (await assertSafeExternalUrl(nextUrl)).toString();
      continue;
    }

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (
      contentType &&
      !contentType.startsWith('image/') &&
      !contentType.startsWith('application/octet-stream') &&
      !contentType.startsWith('binary/octet-stream')
    ) {
      throw new Error(`Unexpected content-type for image: ${contentType}`);
    }

    const contentLengthHeader = res.headers.get('content-length');
    if (contentLengthHeader && Number(contentLengthHeader) > maxBytes) {
      throw new Error(`External image exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit.`);
    }

    // Stream response with hard byte limit to prevent OOM
    if (!res.body) {
      throw new Error('Empty response body.');
    }
    const reader = res.body.getReader();
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          reader.cancel().catch(() => {});
          throw new Error(`External image exceeded ${Math.round(maxBytes / (1024 * 1024))} MB size limit.`);
        }
        chunks.push(Buffer.from(value));
      }
    }

    if (totalBytes === 0) {
      throw new Error('Downloaded image is empty.');
    }

    return Buffer.concat(chunks, totalBytes);
  }

  throw new Error('Failed to fetch external image.');
}

// ================= PATH CONFINEMENT & CSV SANITIZATION =================

const SAFE_MEDIA_ID_REGEX = /^[A-Za-z0-9_-]{1,128}$/;
const SAFE_MEDIA_FILENAME_REGEX = /^[A-Za-z0-9_-]{1,128}\.webp$/;

export function isSafeMediaId(id: string): boolean {
  return typeof id === 'string' && SAFE_MEDIA_ID_REGEX.test(id);
}

export function isSafeMediaFilename(filename: string): boolean {
  return typeof filename === 'string' && SAFE_MEDIA_FILENAME_REGEX.test(filename);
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
