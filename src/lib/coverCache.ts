import crypto from 'crypto';
import dns from 'dns';
import fs from 'fs';
import net from 'net';
import path from 'path';
import sharp from 'sharp';
import {
  isPrivateOrReservedIp,
  isSafeCacheFilename,
  isUuid,
  normalizeExternalCoverUrl,
  resolveConfinedPath,
} from './security';
import { getUploadsDir } from './uploads';

const MAX_REMOTE_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
const FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECT_HOPS = 3;
const MAX_CONCURRENT_DOWNLOADS = 4;
const MAX_QUEUE_SIZE = 200;
const FAILURE_COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes
const MAX_COOLDOWN_ENTRIES = 2_000;

export interface CachedCoverTarget {
  normalizedUrl: string;
  hash: string;
  filename: string;
  localUrl: string;
  cacheDir: string;
  filePath: string;
}

export interface CoverCacheOptions {
  /** Override fetch timeout in milliseconds (default 10s). */
  timeoutMs?: number;
  /** Override max bytes cap (default 10 MB). */
  maxBytes?: number;
  /** Override DNS lookup (primarily for unit tests). */
  dnsLookup?: (hostname: string) => Promise<Array<{ address: string }>>;
  /** Override fetch implementation (primarily for unit tests). */
  fetchFn?: typeof fetch;
  /** Internal test-only flag to permit loopback test servers in unit tests. */
  _allowPrivateHostsForTest?: boolean;
}

interface QueuedTask {
  key: string;
  collectionId: string;
  rawUrl: string;
}

const inFlightDownloads = new Map<string, Promise<string | null>>();
const failedCooldown = new Map<string, number>();
const backgroundQueue: QueuedTask[] = [];
const queuedKeys = new Set<string>();
let activeBackgroundWorkers = 0;

function pruneCooldownMap(now: number): void {
  if (failedCooldown.size <= MAX_COOLDOWN_ENTRIES) return;
  for (const [k, expiresAt] of failedCooldown.entries()) {
    if (expiresAt <= now) {
      failedCooldown.delete(k);
    }
  }
  if (failedCooldown.size > MAX_COOLDOWN_ENTRIES) {
    const toDrop = failedCooldown.size - Math.floor(MAX_COOLDOWN_ENTRIES * 0.8);
    let dropped = 0;
    for (const k of failedCooldown.keys()) {
      failedCooldown.delete(k);
      dropped += 1;
      if (dropped >= toDrop) break;
    }
  }
}

function recordFailureCooldown(key: string): void {
  const now = Date.now();
  pruneCooldownMap(now);
  failedCooldown.set(key, now + FAILURE_COOLDOWN_MS);
}

function isInFailureCooldown(key: string): boolean {
  const expiresAt = failedCooldown.get(key);
  if (!expiresAt) return false;
  if (expiresAt <= Date.now()) {
    failedCooldown.delete(key);
    return false;
  }
  return true;
}

/**
 * Compute deterministic volume cache paths for an external cover URL within a collection.
 * Returns null if `collectionId` is invalid or `rawUrl` is not a safe external HTTP(S) URL.
 */
export function getCachedCoverTarget(
  collectionId: string,
  rawUrl: unknown,
  options: { _allowPrivateHostsForTest?: boolean } = {}
): CachedCoverTarget | null {
  if (!isUuid(collectionId)) return null;

  let normalizedUrl: string | null = null;
  if (options._allowPrivateHostsForTest && typeof rawUrl === 'string') {
    const trimmed = rawUrl.trim();
    if (/^https?:\/\//i.test(trimmed)) {
      normalizedUrl = trimmed;
    }
  } else {
    normalizedUrl = normalizeExternalCoverUrl(rawUrl);
  }

  if (!normalizedUrl) return null;

  const hash = crypto.createHash('sha256').update(normalizedUrl, 'utf8').digest('hex').slice(0, 32);
  const filename = `${hash}.webp`;
  if (!isSafeCacheFilename(filename)) return null;

  const uploadsRoot = getUploadsDir();
  const cacheDir = resolveConfinedPath(uploadsRoot, collectionId, 'cache');
  const filePath = resolveConfinedPath(uploadsRoot, collectionId, 'cache', filename);
  if (!cacheDir || !filePath) return null;

  return {
    normalizedUrl,
    hash,
    filename,
    localUrl: `/uploads/${collectionId}/cache/${filename}`,
    cacheDir,
    filePath,
  };
}

/**
 * Check if a cached WebP cover already exists on the volume for the given external URL.
 * Returns `/uploads/<collectionId>/cache/<hash>.webp` if present, or `null` otherwise.
 */
export async function getExistingCachedCoverUrl(
  collectionId: string,
  rawUrl: unknown,
  options: { _allowPrivateHostsForTest?: boolean } = {}
): Promise<string | null> {
  const target = getCachedCoverTarget(collectionId, rawUrl, options);
  if (!target) return null;

  try {
    await fs.promises.access(target.filePath, fs.constants.R_OK);
    return target.localUrl;
  } catch {
    return null;
  }
}

/**
 * Validate an external URL syntactically and verify that all DNS-resolved IPs are public
 * (blocks SSRF against loopback, RFC1918, link-local, cloud metadata, and private IPv6).
 */
export async function validateExternalCoverUrlWithDns(
  rawUrl: string,
  options: CoverCacheOptions = {}
): Promise<string> {
  const normalized = options._allowPrivateHostsForTest
    ? rawUrl.trim()
    : normalizeExternalCoverUrl(rawUrl);

  if (!normalized) {
    throw new Error('Blocked or invalid external cover URL.');
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error('Invalid external cover URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS cover URLs are supported.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in cover URLs are not allowed.');
  }

  if (options._allowPrivateHostsForTest) {
    return parsed.toString();
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    throw new Error('Missing hostname in cover URL.');
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('External cover URL resolved to a private or reserved IP address.');
    }
    return parsed.toString();
  }

  const lookupFn =
    options.dnsLookup ??
    ((host: string) => dns.promises.lookup(host, { all: true }));

  const records = await lookupFn(hostname);
  if (!records || records.length === 0) {
    throw new Error('Failed to resolve hostname for external cover URL.');
  }

  for (const record of records) {
    if (!record.address || isPrivateOrReservedIp(record.address)) {
      throw new Error('External cover URL resolved to a private or reserved IP address.');
    }
  }

  return parsed.toString();
}

async function readResponseWithCap(res: Response, maxBytes: number): Promise<Buffer> {
  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new Error(`Remote image exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`);
    }
  }

  if (!res.body) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > maxBytes) {
      throw new Error('Remote image is empty or exceeds maximum allowed size.');
    }
    return buf;
  }

  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error(`Remote image exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`);
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }

  if (total === 0) {
    throw new Error('Remote image response was empty.');
  }

  return Buffer.concat(chunks, total);
}

/**
 * Fetch an external cover image with SSRF protection, manual redirect validation,
 * timeout, and strict response byte cap.
 */
export async function fetchExternalImageBuffer(
  rawUrl: string,
  options: CoverCacheOptions = {}
): Promise<Buffer> {
  const timeoutMs = options.timeoutMs ?? FETCH_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? MAX_REMOTE_IMAGE_BYTES;
  const fetchImpl = options.fetchFn ?? fetch;

  let currentUrl = await validateExternalCoverUrlWithDns(rawUrl, options);

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
    const res = await fetchImpl(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent': 'HomeCollection-CoverCache/1.0',
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      // Drain/cancel body to release socket
      await res.body?.cancel().catch(() => {});
      if (!location || hop === MAX_REDIRECT_HOPS) {
        throw new Error('Too many redirects or missing redirect target for external cover.');
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = await validateExternalCoverUrlWithDns(nextUrl, options);
      continue;
    }

    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`External cover host returned HTTP ${res.status}.`);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    // Reject obvious non-image responses before reading full body (sharp also validates bytes)
    if (
      contentType &&
      !contentType.startsWith('image/') &&
      !contentType.includes('octet-stream')
    ) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`Unsupported remote content type: ${contentType}`);
    }

    return readResponseWithCap(res, maxBytes);
  }

  throw new Error('Failed to fetch external cover image.');
}

async function downloadAndStoreCover(
  target: CachedCoverTarget,
  options: CoverCacheOptions
): Promise<string | null> {
  try {
    // Fast path: already cached on disk
    try {
      await fs.promises.access(target.filePath, fs.constants.R_OK);
      return target.localUrl;
    } catch {
      // Not cached yet
    }

    const rawBuffer = await fetchExternalImageBuffer(target.normalizedUrl, options);

    const webpBuffer = await sharp(rawBuffer, { failOn: 'error' })
      .rotate()
      .resize(1000, 1000, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();

    await fs.promises.mkdir(target.cacheDir, { recursive: true });
    const tmpPath = path.join(target.cacheDir, `.${target.hash}.${crypto.randomUUID()}.tmp`);
    try {
      await fs.promises.writeFile(tmpPath, webpBuffer);
      await fs.promises.rename(tmpPath, target.filePath);
    } catch (writeErr) {
      await fs.promises.unlink(tmpPath).catch(() => {});
      throw writeErr;
    }

    return target.localUrl;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[CoverCache] Could not cache ${target.normalizedUrl}: ${message}`);
    return null;
  }
}

/**
 * Download and store an external cover URL into the volume right now (deduplicated).
 * Clears any prior failure cooldown so explicit saves/edits can retry immediately.
 * Returns `/uploads/<collectionId>/cache/<hash>.webp` on success, or `null` on failure.
 */
export async function cacheExternalCoverNow(
  collectionId: string,
  rawUrl: unknown,
  options: CoverCacheOptions = {}
): Promise<string | null> {
  const target = getCachedCoverTarget(collectionId, rawUrl, options);
  if (!target) return null;

  const key = `${collectionId}:${target.hash}`;
  failedCooldown.delete(key);

  const existingPromise = inFlightDownloads.get(key);
  if (existingPromise) {
    return existingPromise;
  }

  const downloadPromise = downloadAndStoreCover(target, options)
    .then((result) => {
      if (!result) {
        recordFailureCooldown(key);
      }
      return result;
    })
    .finally(() => {
      inFlightDownloads.delete(key);
    });

  inFlightDownloads.set(key, downloadPromise);
  return downloadPromise;
}

/**
 * Attempt to cache an external cover eagerly with a short wait budget.
 * If the download finishes within `waitMs`, returns the local URL; otherwise lets the download
 * continue in the background and returns `null` so the caller falls back to the external link.
 */
export async function cacheExternalCoverWithBudget(
  collectionId: string,
  rawUrl: unknown,
  waitMs = 4_000,
  options: CoverCacheOptions = {}
): Promise<string | null> {
  const existing = await getExistingCachedCoverUrl(collectionId, rawUrl, options);
  if (existing) return existing;

  const task = cacheExternalCoverNow(collectionId, rawUrl, options);
  if (waitMs <= 0) return null;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), waitMs);
      timer.unref?.();
    });
    return await Promise.race([task, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function pumpBackgroundQueue(): void {
  while (activeBackgroundWorkers < MAX_CONCURRENT_DOWNLOADS && backgroundQueue.length > 0) {
    const next = backgroundQueue.shift();
    if (!next) break;
    queuedKeys.delete(next.key);

    if (isInFailureCooldown(next.key) || inFlightDownloads.has(next.key)) {
      continue;
    }

    activeBackgroundWorkers += 1;
    void cacheExternalCoverNow(next.collectionId, next.rawUrl)
      .catch(() => null)
      .finally(() => {
        activeBackgroundWorkers -= 1;
        pumpBackgroundQueue();
      });
  }
}

/**
 * Enqueue a non-blocking background download for an uncached external cover URL.
 * Respects concurrency limits, in-flight deduplication, and failure cooldowns.
 */
export function enqueueExternalCoverCache(collectionId: string, rawUrl: unknown): void {
  const target = getCachedCoverTarget(collectionId, rawUrl);
  if (!target) return;

  const key = `${collectionId}:${target.hash}`;
  if (inFlightDownloads.has(key) || queuedKeys.has(key) || isInFailureCooldown(key)) {
    return;
  }
  if (backgroundQueue.length >= MAX_QUEUE_SIZE) {
    return;
  }

  queuedKeys.add(key);
  backgroundQueue.push({ key, collectionId, rawUrl: target.normalizedUrl });
  pumpBackgroundQueue();
}

/**
 * Delete a single cached external cover file from the volume.
 */
export async function deleteCachedCoverByUrl(
  collectionId: string,
  rawUrl: unknown,
  options: { _allowPrivateHostsForTest?: boolean } = {}
): Promise<void> {
  const target = getCachedCoverTarget(collectionId, rawUrl, options);
  if (!target) return;

  try {
    await fs.promises.unlink(target.filePath);
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      console.error('[CoverCache] Failed to delete cached cover:', target.filePath, err);
    }
  }
}

/**
 * Reset in-memory queues and cooldowns (for isolated unit tests).
 */
export function resetCoverCacheStateForTests(): void {
  failedCooldown.clear();
  backgroundQueue.length = 0;
  queuedKeys.clear();
}
