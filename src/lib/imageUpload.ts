/**
 * Client-side image compression helper for cover photo uploads.
 * Resizes large camera/device photos to max 800px and encodes as WebP/JPEG
 * before sending to the backend (where Sharp further optimizes to local WebP).
 */
export async function compressImageFileToDataUrl(
  file: File,
  options: { maxBytes?: number; maxDimension?: number; quality?: number } = {}
): Promise<string> {
  const { maxBytes = 15 * 1024 * 1024, maxDimension = 800, quality = 0.82 } = options;

  if (!file.type.startsWith('image/')) {
    throw new Error('Please select a valid image file.');
  }
  if (file.size > maxBytes) {
    throw new Error(`Image file is too large (max ${Math.round(maxBytes / (1024 * 1024))} MB).`);
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  // Downscale via offscreen canvas when running in browser
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid or corrupted image file.'));
      el.src = rawDataUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return rawDataUrl;

    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Prefer WebP when supported, fallback to JPEG
    const webp = canvas.toDataURL('image/webp', quality);
    if (webp.startsWith('data:image/webp')) {
      return webp;
    }
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return rawDataUrl;
  }
}
