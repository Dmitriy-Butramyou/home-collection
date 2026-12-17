import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import {
  decodeSafeDataImageUri,
  isSafeMediaFilename,
  isUuid,
  resolveConfinedPath,
} from './security';

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const LOCAL_UPLOAD_URL_REGEX =
  /^\/uploads\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp)$/i;

export function getUploadsDir(): string {
  const configured = process.env.UPLOADS_DIR?.trim() || './uploads';
  return path.resolve(process.cwd(), configured);
}

/**
 * Ensure the configured uploads/covers volume directory exists and is writable.
 * Never throws so the server can still start and fall back to external links if a volume is temporarily unavailable.
 */
export async function ensureUploadsDirAccessible(): Promise<{ dir: string; writable: boolean }> {
  const dir = getUploadsDir();
  try {
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.access(dir, fs.constants.R_OK | fs.constants.W_OK);
    return { dir, writable: true };
  } catch (err) {
    console.warn('[Uploads] Storage directory is not accessible/writable:', dir, err);
    return { dir, writable: false };
  }
}

/**
 * Decode a base64 image data URI, verify & convert to max-1000px WebP via sharp,
 * and write to `uploads/<collectionId>/<uuid>.webp` with strict path confinement.
 */
export async function saveUploadedImage(collectionId: string, dataUri: string): Promise<string> {
  if (!isUuid(collectionId)) {
    throw new Error('Invalid collection ID for image upload.');
  }
  if (!dataUri || typeof dataUri !== 'string') {
    throw new Error('Image data URI is required.');
  }

  const rawBuffer = decodeSafeDataImageUri(dataUri, MAX_UPLOAD_BYTES);
  if (!rawBuffer) {
    throw new Error('Unsupported image format. Please upload a JPEG, PNG, WebP, GIF, or AVIF image.');
  }

  let webpBuffer: Buffer;
  try {
    webpBuffer = await sharp(rawBuffer, { failOn: 'error' })
      .rotate()
      .resize(1000, 1000, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    throw new Error('Invalid or corrupted image file.');
  }

  const fileName = `${crypto.randomUUID()}.webp`;
  const uploadsRoot = getUploadsDir();
  const collectionDir = resolveConfinedPath(uploadsRoot, collectionId);
  const targetFile = resolveConfinedPath(uploadsRoot, collectionId, fileName);

  if (!collectionDir || !targetFile) {
    throw new Error('Invalid upload target path.');
  }

  await fs.promises.mkdir(collectionDir, { recursive: true });
  await fs.promises.writeFile(targetFile, webpBuffer);

  return `/uploads/${collectionId}/${fileName}`;
}

/**
 * Parse and validate a local upload path `/uploads/<collectionId>/<filename>.webp`.
 */
export function parseLocalUploadUrl(
  rawUrl: unknown
): { collectionId: string; filename: string } | null {
  if (typeof rawUrl !== 'string') return null;
  const match = rawUrl.trim().match(LOCAL_UPLOAD_URL_REGEX);
  if (!match) return null;
  const [, collectionId, filename] = match;
  if (!isUuid(collectionId) || !isSafeMediaFilename(filename)) return null;
  return { collectionId, filename };
}

/**
 * Delete a single local uploaded image by its `/uploads/<collectionId>/<uuid>.webp` URL.
 */
export async function deleteLocalUploadByUrl(rawUrl: unknown): Promise<void> {
  const parsed = parseLocalUploadUrl(rawUrl);
  if (!parsed) return;

  const targetFile = resolveConfinedPath(getUploadsDir(), parsed.collectionId, parsed.filename);
  if (!targetFile) return;

  try {
    await fs.promises.unlink(targetFile);
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      console.error('[Uploads] Failed to delete local file:', targetFile, err);
    }
  }
}

/**
 * Delete all uploaded images belonging to a deleted collection.
 */
export async function deleteCollectionUploads(collectionId: string): Promise<void> {
  if (!isUuid(collectionId)) return;
  const targetDir = resolveConfinedPath(getUploadsDir(), collectionId);
  if (!targetDir) return;

  try {
    await fs.promises.rm(targetDir, { recursive: true, force: true });
  } catch (err) {
    console.error('[Uploads] Failed to delete collection uploads directory:', targetDir, err);
  }
}
