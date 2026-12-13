import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import {
  fetchSafeExternalImage,
  isSafeCoverUrl,
  isSafeMediaId,
  resolveConfinedPath,
} from './security';

export type MediaCollectionName = 'books' | 'vinyls' | 'games';

export interface LocalizableItem {
  id: string;
  externalCoverUrl?: string | null;
  coverUrl?: string | null;
  localCoverPath?: string | null;
  localizationFailed?: boolean;
  [key: string]: any;
}

export interface LocalizationResult {
  success: boolean;
  localCoverPath?: string | null;
  externalCoverUrl?: string | null;
  error?: string;
  skipped?: boolean;
}

export interface LocalizationStatus {
  total: number;
  localized: number;
  pending: number;
  failed: number;
  queueSize: number;
  isProcessing: boolean;
  details: {
    books: { total: number; localized: number; failed: number };
    vinyls: { total: number; localized: number; failed: number };
    games: { total: number; localized: number; failed: number };
  };
}

// Media storage directories (Local server disk storage - zero cost)
const PUBLIC_MEDIA_DIR = path.join(process.cwd(), 'public', 'media');

// In-flight promise cache to prevent duplicate concurrent processing of the exact same item
const inFlightTasks = new Map<string, Promise<LocalizationResult>>();

// Concurrency queue
interface QueueTask {
  collectionName: MediaCollectionName;
  item: LocalizableItem;
  updateCallback?: (updatedFields: {
    localCoverPath: string | null;
    externalCoverUrl: string;
    localizationFailed: boolean;
  }) => Promise<void>;
  forceRetry?: boolean;
  resolve: (value: LocalizationResult) => void;
  reject: (reason?: any) => void;
}

const taskQueue: QueueTask[] = [];
let activeWorkers = 0;
const MAX_CONCURRENT = 3;

/**
 * Downloads image buffer using SSRF-safe validation with single retry on transient failure.
 */
async function fetchImageBufferWithRetry(url: string): Promise<Buffer> {
  try {
    return await fetchSafeExternalImage(url, {
      timeoutMs: 10_000,
      maxBytes: 10 * 1024 * 1024,
      maxRedirects: 3,
    });
  } catch (firstErr: any) {
    // Do not retry explicit SSRF/security rejections
    if (
      firstErr?.message?.includes('Refused to fetch') ||
      firstErr?.message?.includes('not an allowed external') ||
      firstErr?.message?.includes('Unsupported or unsafe')
    ) {
      throw firstErr;
    }
    console.warn(`[MediaService] Initial fetch failed for ${url} (${firstErr.message}), retrying once...`);
    await new Promise((r) => setTimeout(r, 800));
    return await fetchSafeExternalImage(url, {
      timeoutMs: 10_000,
      maxBytes: 10 * 1024 * 1024,
      maxRedirects: 3,
    });
  }
}

/**
 * Core image optimization pipeline
 * - Downscale to max width 400px (maintaining aspect ratio)
 * - Convert to WebP format
 * - 80% quality compression
 */
async function optimizeImageToWebP(inputBuffer: Buffer): Promise<Buffer> {
  return await sharp(inputBuffer)
    .rotate() // Automatically orient based on EXIF
    .resize({
      width: 400,
      withoutEnlargement: true,
      fit: 'inside',
    })
    .webp({
      quality: 80,
      effort: 4,
    })
    .toBuffer();
}

/**
 * Process single item localization
 */
export async function executeLocalization(
  collectionName: MediaCollectionName,
  item: LocalizableItem,
  updateCallback?: (updatedFields: {
    localCoverPath: string | null;
    externalCoverUrl: string;
    localizationFailed: boolean;
  }) => Promise<void>,
  forceRetry = false
): Promise<LocalizationResult> {
  const itemId = item.id;
  if (!isSafeMediaId(itemId)) {
    return { success: false, error: 'Invalid item ID for media storage', skipped: true };
  }
  const collectionDir = path.join(PUBLIC_MEDIA_DIR, collectionName);
  const localDiskFilePath = resolveConfinedPath(collectionDir, `${itemId}.webp`);
  if (!localDiskFilePath) {
    return { success: false, error: 'Refused unsafe media path', skipped: true };
  }
  const webPath = `/media/${collectionName}/${itemId}.webp`;

  // 1. Check: Does local file already exist on local disk?
  if (fs.existsSync(localDiskFilePath) && !forceRetry) {
    return { success: true, localCoverPath: webPath, skipped: true };
  }

  // 2. Fetch: Get externalCoverUrl
  const sourceUrl = (item.externalCoverUrl || item.coverUrl || '').trim();
  if (!sourceUrl) {
    return { success: false, error: 'No external cover URL provided', skipped: true };
  }

  // If already flagged as failed and not forcing retry, avoid infinite loop
  if (item.localizationFailed && !forceRetry) {
    return {
      success: false,
      error: 'Previous localization attempt failed. Skipped to prevent infinite loop.',
      skipped: true,
    };
  }

  // 3. Download image with retry
  let rawBuffer: Buffer;
  try {
    rawBuffer = await fetchImageBufferWithRetry(sourceUrl);
  } catch (fetchErr: any) {
    console.error(`[MediaService] Failed to download image for ${collectionName}/${itemId} (${sourceUrl}):`, fetchErr.message);

    // Mark localizationFailed: true
    if (updateCallback) {
      try {
        await updateCallback({
          localCoverPath: null,
          externalCoverUrl: sourceUrl,
          localizationFailed: true,
        });
      } catch (cbErr) {
        console.error('[MediaService] Error updating failure flag:', cbErr);
      }
    }

    return {
      success: false,
      error: `Download failed: ${fetchErr.message}`,
    };
  }

  // 4. Process: Image Optimization (Format: WebP, Max width: 400px, 80% quality)
  let optimizedBuffer: Buffer;
  try {
    optimizedBuffer = await optimizeImageToWebP(rawBuffer);
  } catch (procErr: any) {
    console.error(`[MediaService] Sharp image processing failed for ${collectionName}/${itemId}:`, procErr.message);

    if (updateCallback) {
      try {
        await updateCallback({
          localCoverPath: null,
          externalCoverUrl: sourceUrl,
          localizationFailed: true,
        });
      } catch {}
    }

    return {
      success: false,
      error: `Optimization failed: ${procErr.message}`,
    };
  }

  // 5. Save to local server disk (public/media/...) at zero cost
  try {
    const colDir = path.join(PUBLIC_MEDIA_DIR, collectionName);
    if (!fs.existsSync(colDir)) {
      fs.mkdirSync(colDir, { recursive: true });
    }
    fs.writeFileSync(localDiskFilePath, optimizedBuffer);
    console.log(`[MediaService] Saved optimized WebP to local disk: ${localDiskFilePath} (${Math.round(optimizedBuffer.length / 1024)} KB)`);
  } catch (fsErr: any) {
    console.error(`[MediaService] Failed to write local media file:`, fsErr);
    return {
      success: false,
      error: `Failed to write file to local disk: ${fsErr.message}`,
    };
  }

  // 6. Update database document with localCoverPath and externalCoverUrl
  const finalStoragePath = webPath;
  if (updateCallback) {
    try {
      await updateCallback({
        localCoverPath: finalStoragePath,
        externalCoverUrl: sourceUrl,
        localizationFailed: false,
      });
      console.log(`[MediaService] Updated document for ${collectionName}/${itemId} with localCoverPath=${finalStoragePath}`);
    } catch (dbErr: any) {
      console.error(`[MediaService] Database update failed for ${collectionName}/${itemId}:`, dbErr);
    }
  }

  return {
    success: true,
    localCoverPath: finalStoragePath,
    externalCoverUrl: sourceUrl,
  };
}

// Pending (queued + in-flight) promise cache to prevent duplicate queueing of the exact same item
const queuedPromises = new Map<string, Promise<LocalizationResult>>();

/**
 * Convert an uploaded data:image/*;base64 URI directly to an optimized local WebP file
 * so multi-MB base64 payloads are never stored inside Firestore (1 MB document limit).
 */
export async function saveInlineImageUpload(
  collectionName: MediaCollectionName,
  itemId: string,
  dataUri: string
): Promise<string | null> {
  if (!dataUri.trim().startsWith('data:image/')) {
    return null;
  }
  if (!isSafeMediaId(itemId)) {
    throw new Error('Invalid item ID for media upload.');
  }
  const colDir = path.join(PUBLIC_MEDIA_DIR, collectionName);
  const localDiskFilePath = resolveConfinedPath(colDir, `${itemId}.webp`);
  if (!localDiskFilePath) {
    throw new Error('Refused unsafe media path.');
  }

  const rawBuffer = await fetchSafeExternalImage(dataUri, { maxBytes: 10 * 1024 * 1024 });
  const optimizedBuffer = await optimizeImageToWebP(rawBuffer);

  await fs.promises.mkdir(colDir, { recursive: true });
  const tmpPath = `${localDiskFilePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.promises.writeFile(tmpPath, optimizedBuffer);
  await fs.promises.rename(tmpPath, localDiskFilePath);

  console.log(
    `[MediaService] Saved uploaded cover directly to WebP: ${localDiskFilePath} (${Math.round(optimizedBuffer.length / 1024)} KB)`
  );
  return `/media/${collectionName}/${itemId}.webp`;
}

/**
 * Worker pool processor for concurrency control
 */
function processNextInQueue(): void {
  if (activeWorkers >= MAX_CONCURRENT || taskQueue.length === 0) {
    return;
  }

  const nextTask = taskQueue.shift();
  if (!nextTask) return;

  activeWorkers++;
  const taskKey = `${nextTask.collectionName}_${nextTask.item.id}`;

  const executionPromise = executeLocalization(
    nextTask.collectionName,
    nextTask.item,
    nextTask.updateCallback,
    nextTask.forceRetry
  )
    .then((result) => {
      nextTask.resolve(result);
      return result;
    })
    .catch((err) => {
      nextTask.reject(err);
      return { success: false, error: err?.message || String(err) };
    })
    .finally(() => {
      inFlightTasks.delete(taskKey);
      queuedPromises.delete(taskKey);
      activeWorkers--;
      // Process next queued task
      setImmediate(processNextInQueue);
    });

  inFlightTasks.set(taskKey, executionPromise);
}

/**
 * Public method: Queue item localization with concurrency limits and deduplication
 */
export function queueLocalization(
  collectionName: MediaCollectionName,
  item: LocalizableItem,
  updateCallback?: (updatedFields: {
    localCoverPath: string | null;
    externalCoverUrl: string;
    localizationFailed: boolean;
  }) => Promise<void>,
  forceRetry = false
): Promise<LocalizationResult> {
  const taskKey = `${collectionName}_${item.id}`;

  // If already queued or in flight, return existing promise instead of pushing duplicates
  if (!forceRetry) {
    const existing = inFlightTasks.get(taskKey) || queuedPromises.get(taskKey);
    if (existing) {
      return existing;
    }
  }

  const promise = new Promise<LocalizationResult>((resolve, reject) => {
    taskQueue.push({
      collectionName,
      item,
      updateCallback,
      forceRetry,
      resolve,
      reject,
    });
    processNextInQueue();
  });

  if (!forceRetry) {
    queuedPromises.set(taskKey, promise);
  }
  return promise;
}

/**
 * Helper to ensure media directory exists on boot
 */
export function initializeMediaStorage(): void {
  for (const sub of ['books', 'vinyls', 'games']) {
    const dir = path.join(PUBLIC_MEDIA_DIR, sub);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

/**
 * Get current localization service stats and status
 */
export function getQueueStatus(): {
  activeWorkers: number;
  maxConcurrent: number;
  queueLength: number;
  inFlightCount: number;
} {
  return {
    activeWorkers,
    maxConcurrent: MAX_CONCURRENT,
    queueLength: taskQueue.length,
    inFlightCount: inFlightTasks.size,
  };
}

/**
 * Just-In-Time on-demand media resolver for the media proxy route (/media/:collection/:file)
 * If the file is already on disk, returns its path immediately.
 * If missing, downloads the source, optimizes it to WebP via Sharp, writes it to disk, and updates the item.
 * If optimization fails (e.g. host blocks or 404), returns redirectUrl so the caller can 302 redirect.
 */
export async function getOrGenerateLocalMedia(
  collectionName: MediaCollectionName,
  item: LocalizableItem,
  updateCallback?: (updatedFields: {
    localCoverPath: string | null;
    externalCoverUrl: string;
    localizationFailed: boolean;
  }) => Promise<void>
): Promise<{ success: boolean; filePath?: string; redirectUrl?: string; error?: string }> {
  const itemId = item.id;
  if (!isSafeMediaId(itemId)) {
    return { success: false, error: 'Invalid item ID for media lookup.' };
  }
  const collectionDir = path.join(PUBLIC_MEDIA_DIR, collectionName);
  const localDiskFilePath = resolveConfinedPath(collectionDir, `${itemId}.webp`);
  if (!localDiskFilePath) {
    return { success: false, error: 'Unsafe media path rejected.' };
  }

  const sourceUrl = (item.externalCoverUrl || item.coverUrl || '').trim();
  const safeRedirectUrl =
    sourceUrl && isSafeCoverUrl(sourceUrl, { allowDataImage: false }) ? sourceUrl : undefined;

  // Fast path: file already exists on disk
  if (fs.existsSync(localDiskFilePath)) {
    return { success: true, filePath: localDiskFilePath };
  }

  if (!sourceUrl) {
    return { success: false, error: 'No source URL available for this item.' };
  }

  const taskKey = `${collectionName}_${itemId}`;

  // If another request is currently localizing this item, wait for it
  if (inFlightTasks.has(taskKey)) {
    try {
      const existingResult = await inFlightTasks.get(taskKey)!;
      if (existingResult.success && fs.existsSync(localDiskFilePath)) {
        return { success: true, filePath: localDiskFilePath };
      }
    } catch {}
  }

  // Execute directly with high priority
  const executionPromise = executeLocalization(collectionName, item, updateCallback, true);
  inFlightTasks.set(taskKey, executionPromise);

  try {
    const result = await executionPromise;
    if (result.success && fs.existsSync(localDiskFilePath)) {
      return { success: true, filePath: localDiskFilePath };
    }
    // Localization failed, provide external URL as redirect fallback only if safe HTTP(S)
    return { success: false, redirectUrl: safeRedirectUrl, error: result.error };
  } catch (err: any) {
    return { success: false, redirectUrl: safeRedirectUrl, error: err?.message || String(err) };
  } finally {
    inFlightTasks.delete(taskKey);
  }
}

