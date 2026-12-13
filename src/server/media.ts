import express, { type Express, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { getFirestoreDb, doc, getDoc } from '../lib/firebaseServer';
import { getAllVinyls, getVinylById, updateVinyl } from '../lib/vinylServer';
import { getAllGames, getGameById, updateGame } from '../lib/gameServer';
import {
  queueLocalization,
  getOrGenerateLocalMedia,
  getQueueStatus,
  type MediaCollectionName,
} from '../lib/mediaOptimizationService';
import {
  isSafeCoverUrl,
  isSafeMediaFilename,
  resolveConfinedPath,
} from '../lib/security';
import {
  requireAuth,
  requireAdmin,
  getClientIp,
  mediaJitRateLimiter,
  type AuthenticatedRequest,
} from './auth';
import {
  getBooksCache,
  normalizeBook,
  updateBookDocument,
  getTodayString,
} from './books';

export function triggerLocalizationIfOwner(
  role: string | undefined,
  collectionName: MediaCollectionName,
  item: any
): void {
  if (role !== 'admin') return;
  if (!item) return;

  const sourceUrl = item.externalCoverUrl || item.coverUrl;
  if (!sourceUrl || item.localCoverPath || item.localizationFailed) {
    return;
  }

  if (collectionName === 'books') {
    queueLocalization('books', item, async (fields) => {
      await updateBookDocument(item.id, fields);
    }).catch(() => {});
  } else if (collectionName === 'vinyls') {
    queueLocalization('vinyls', item, async (fields) => {
      await updateVinyl(item.id, fields);
    }).catch(() => {});
  } else if (collectionName === 'games') {
    queueLocalization('games', item, async (fields) => {
      await updateGame(item.id, fields);
    }).catch(() => {});
  }
}

export function batchTriggerLocalizationIfOwner(
  role: string | undefined,
  collectionName: MediaCollectionName,
  items: any[],
  limit = 8
): void {
  if (role !== 'admin') return;
  let queued = 0;
  for (const item of items) {
    const sourceUrl = item.externalCoverUrl || item.coverUrl;
    if (sourceUrl && !item.localCoverPath && !item.localizationFailed) {
      triggerLocalizationIfOwner(role, collectionName, item);
      queued++;
      if (queued >= limit) break;
    }
  }
}

export async function warmMissingMedia(collectionName: MediaCollectionName): Promise<void> {
  try {
    let items: any[] = [];
    if (collectionName === 'books') items = getBooksCache();
    else if (collectionName === 'vinyls') items = await getAllVinyls();
    else if (collectionName === 'games') items = await getAllGames();

    for (const item of items) {
      const sourceUrl = item.externalCoverUrl || item.coverUrl;
      if (!sourceUrl || item.localizationFailed) continue;
      const localFilePath = path.join(process.cwd(), 'public', 'media', collectionName, `${item.id}.webp`);
      if (!fs.existsSync(localFilePath)) {
        queueLocalization(collectionName, item, async (fields) => {
          if (collectionName === 'books') await updateBookDocument(item.id, fields);
          else if (collectionName === 'vinyls') await updateVinyl(item.id, fields);
          else if (collectionName === 'games') await updateGame(item.id, fields);
        }).catch(() => {});
      }
    }
  } catch (err) {
    console.warn(`[MediaWarm] Warning warming ${collectionName}:`, err);
  }
}

function generateFallbackPlaceholderSvg(label: string, category: string): string {
  const safeLabel = (label || 'Media Item').slice(0, 30).replace(/[<>&"']/g, '');
  const safeCat = (category || 'Library').toUpperCase().replace(/[<>&"']/g, '');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="550" viewBox="0 0 400 550">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#1c1917" />
      <stop offset="100%" stop-color="#0c0a09" />
    </linearGradient>
  </defs>
  <rect width="100%" height="100%" fill="url(#bg)" />
  <rect x="16" y="16" width="368" height="518" rx="8" fill="none" stroke="#292524" stroke-width="2" />
  <circle cx="200" cy="220" r="48" fill="#292524" stroke="#d97706" stroke-width="2" opacity="0.6" />
  <path d="M185 220 L215 220 M200 205 L200 235" stroke="#d97706" stroke-width="3" stroke-linecap="round" />
  <text x="200" y="300" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="12" font-weight="700" letter-spacing="2" fill="#d97706" text-anchor="middle">${safeCat}</text>
  <text x="200" y="330" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="15" font-weight="600" fill="#f5f5f4" text-anchor="middle">${safeLabel}</text>
  <text x="200" y="355" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="12" fill="#78716c" text-anchor="middle">Cover Preview</text>
</svg>`;
}

function sendFallbackSvg(res: Response, status: number, label: string, category: string) {
  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  res.setHeader('Content-Security-Policy', 'sandbox');
  res.setHeader('Cache-Control', status === 200 ? 'public, max-age=86400' : 'no-store');
  return res.status(status).send(generateFallbackPlaceholderSvg(label, category));
}

function sanitizeArchiveFilenameSegment(raw: string): string {
  return (raw || '')
    .normalize('NFC')
    .replace(/\.\.+/g, ' ')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, ' ')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '')
    .slice(0, 140)
    .replace(/[._]+$/g, '');
}

function buildUniqueArchiveEntryName(
  folder: 'book' | 'vinyl' | 'game',
  parts: Array<string | undefined | null>,
  fallbackId: string,
  usedNames: Set<string>
): string {
  const sanitizedParts = parts
    .map((p) => sanitizeArchiveFilenameSegment(p || ''))
    .filter(Boolean);

  let base = sanitizedParts.join('_');
  if (!base) {
    base = sanitizeArchiveFilenameSegment(fallbackId) || 'image';
  }
  base = base.slice(0, 150).replace(/[._]+$/g, '') || 'image';

  let candidate = `${folder}/${base}.webp`;
  let counter = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    candidate = `${folder}/${base}_${counter}.webp`;
    counter++;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

async function runTasksWithConcurrency<T>(
  tasks: Array<() => Promise<T>>,
  concurrency = 4
): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < tasks.length) {
      const current = nextIndex++;
      results[current] = await tasks[current]();
    }
  }

  const workerCount = Math.min(concurrency, tasks.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

export function registerMediaRoutes(app: Express): void {
  // Direct media file server (strictly confined to WebP covers under books/vinyls/games)
  for (const mediaCol of ['books', 'vinyls', 'games'] as const) {
    app.use(
      `/media/${mediaCol}`,
      (req: Request, res: Response, next: () => void) => {
        if (!req.path.endsWith('.webp')) {
          return res.status(404).end();
        }
        next();
      },
      express.static(path.join(process.cwd(), 'public', 'media', mediaCol), {
        maxAge: '30d',
        immutable: true,
        dotfiles: 'deny',
        index: false,
        setHeaders: (res) => {
          res.setHeader('Content-Type', 'image/webp');
        },
      })
    );
  }

  // JIT WebP proxy & fallback route
  app.get('/media/:collection/:file', async (req: Request, res: Response) => {
    const col = req.params.collection as MediaCollectionName;
    if (col !== 'books' && col !== 'vinyls' && col !== 'games') {
      return sendFallbackSvg(res, 404, 'Invalid Category', 'Error');
    }

    const rawFile = req.params.file;
    if (!isSafeMediaFilename(rawFile)) {
      return sendFallbackSvg(res, 400, 'Invalid Media Path', 'Error');
    }

    const collectionBaseDir = path.join(process.cwd(), 'public', 'media', col);
    const filePath = resolveConfinedPath(collectionBaseDir, rawFile);
    if (!filePath) {
      return sendFallbackSvg(res, 400, 'Invalid Media Path', 'Error');
    }

    if (fs.existsSync(filePath)) {
      res.setHeader('Content-Type', 'image/webp');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return res.sendFile(filePath);
    }

    const ip = getClientIp(req);
    const limit = mediaJitRateLimiter.record(`media-jit:${ip}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      return sendFallbackSvg(res, 429, 'Rate Limited', col);
    }

    const itemId = path.parse(rawFile).name;
    let item: any = null;
    let updateCallback: ((fields: any) => Promise<void>) | undefined;

    if (col === 'books') {
      item = getBooksCache().find((b) => b.id === itemId);
      if (!item) {
        const db = getFirestoreDb();
        if (db) {
          try {
            const snap = await getDoc(doc(db, 'books', itemId));
            if (snap.exists()) item = normalizeBook(snap.data());
          } catch {}
        }
      }
      if (item) {
        updateCallback = async (fields) => {
          await updateBookDocument(itemId, fields);
        };
      }
    } else if (col === 'vinyls') {
      item = await getVinylById(itemId);
      if (item) {
        updateCallback = async (fields) => {
          await updateVinyl(itemId, fields);
        };
      }
    } else if (col === 'games') {
      item = await getGameById(itemId);
      if (item) {
        updateCallback = async (fields) => {
          await updateGame(itemId, fields);
        };
      }
    }

    if (item) {
      const outcome = await getOrGenerateLocalMedia(col, item, updateCallback);
      if (outcome.success && outcome.filePath && fs.existsSync(outcome.filePath)) {
        res.setHeader('Content-Type', 'image/webp');
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        return res.sendFile(outcome.filePath);
      }

      if (outcome.redirectUrl && isSafeCoverUrl(outcome.redirectUrl, { allowDataImage: false, allowLocalMediaPath: false })) {
        return res.redirect(302, outcome.redirectUrl);
      }
    }

    return sendFallbackSvg(res, 200, item?.title || itemId, col);
  });

  // Media Localization Status (Owner Only)
  app.get('/api/media/status', requireAuth, requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
    const books = getBooksCache();
    const booksTotal = books.length;
    const booksLocalized = books.filter((b) => Boolean(b.localCoverPath)).length;
    const booksFailed = books.filter((b) => Boolean(b.localizationFailed)).length;
    const booksPending = books.filter((b) => (b.externalCoverUrl || b.coverUrl) && !b.localCoverPath && !b.localizationFailed).length;

    const vinyls = await getAllVinyls();
    const vinylsTotal = vinyls.length;
    const vinylsLocalized = vinyls.filter((v) => Boolean(v.localCoverPath)).length;
    const vinylsFailed = vinyls.filter((v) => Boolean(v.localizationFailed)).length;
    const vinylsPending = vinyls.filter((v) => (v.externalCoverUrl || v.coverUrl) && !v.localCoverPath && !v.localizationFailed).length;

    const games = await getAllGames();
    const gamesTotal = games.length;
    const gamesLocalized = games.filter((g) => Boolean(g.localCoverPath)).length;
    const gamesFailed = games.filter((g) => Boolean(g.localizationFailed)).length;
    const gamesPending = games.filter((g) => (g.externalCoverUrl || g.coverUrl) && !g.localCoverPath && !g.localizationFailed).length;

    res.json({
      total: booksTotal + vinylsTotal + gamesTotal,
      localized: booksLocalized + vinylsLocalized + gamesLocalized,
      pending: booksPending + vinylsPending + gamesPending,
      failed: booksFailed + vinylsFailed + gamesFailed,
      queue: getQueueStatus(),
      collections: {
        books: { total: booksTotal, localized: booksLocalized, pending: booksPending, failed: booksFailed },
        vinyls: { total: vinylsTotal, localized: vinylsLocalized, pending: vinylsPending, failed: vinylsFailed },
        games: { total: gamesTotal, localized: gamesLocalized, pending: gamesPending, failed: gamesFailed },
      },
    });
  });

  // Trigger Localization on a single item (Owner Only)
  app.post('/api/media/localize/:collection/:id', requireAuth, requireAdmin, async (req: Request, res: Response) => {
    const col = req.params.collection as MediaCollectionName;
    const id = req.params.id;

    if (col !== 'books' && col !== 'vinyls' && col !== 'games') {
      return res.status(400).json({ error: 'Invalid collection. Must be books, vinyls, or games.' });
    }

    let item: any = null;
    let updateCallback: ((fields: any) => Promise<void>) | undefined;

    if (col === 'books') {
      item = getBooksCache().find((b) => b.id === id);
      if (!item) return res.status(404).json({ error: 'Book not found' });
      updateCallback = async (fields) => {
        await updateBookDocument(id, fields);
      };
    } else if (col === 'vinyls') {
      item = await getVinylById(id);
      if (!item) return res.status(404).json({ error: 'Vinyl not found' });
      updateCallback = async (fields) => {
        await updateVinyl(id, fields);
      };
    } else if (col === 'games') {
      item = await getGameById(id);
      if (!item) return res.status(404).json({ error: 'Game not found' });
      updateCallback = async (fields) => {
        await updateGame(id, fields);
      };
    }

    try {
      const result = await queueLocalization(col, item, updateCallback, true);
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Trigger Batch Localization across all collections (Owner Only)
  app.post('/api/media/localize-all', requireAuth, requireAdmin, async (_req: Request, res: Response) => {
    let queuedCount = 0;

    for (const b of getBooksCache()) {
      const url = b.externalCoverUrl || b.coverUrl;
      if (url && !b.localCoverPath && !b.localizationFailed) {
        queueLocalization('books', b, async (fields) => {
          await updateBookDocument(b.id, fields);
        }).catch(() => {});
        queuedCount++;
      }
    }

    const vinyls = await getAllVinyls();
    for (const v of vinyls) {
      const url = v.externalCoverUrl || v.coverUrl;
      if (url && !v.localCoverPath && !v.localizationFailed) {
        queueLocalization('vinyls', v, async (fields) => {
          await updateVinyl(v.id, fields);
        }).catch(() => {});
        queuedCount++;
      }
    }

    const games = await getAllGames();
    for (const g of games) {
      const url = g.externalCoverUrl || g.coverUrl;
      if (url && !g.localCoverPath && !g.localizationFailed) {
        queueLocalization('games', g, async (fields) => {
          await updateGame(g.id, fields);
        }).catch(() => {});
        queuedCount++;
      }
    }

    res.json({
      success: true,
      message: `Batch localization started. Queued ${queuedCount} items for processing.`,
      queuedCount,
      queue: getQueueStatus(),
    });
  });

  // Retry Failed Items (Owner Only)
  app.post('/api/media/retry-failed', requireAuth, requireAdmin, async (_req: Request, res: Response) => {
    let retriedCount = 0;

    for (const b of getBooksCache()) {
      if (b.localizationFailed) {
        b.localizationFailed = false;
        queueLocalization('books', b, async (fields) => {
          await updateBookDocument(b.id, fields);
        }, true).catch(() => {});
        retriedCount++;
      }
    }

    const vinyls = await getAllVinyls();
    for (const v of vinyls) {
      if (v.localizationFailed) {
        v.localizationFailed = false;
        queueLocalization('vinyls', v, async (fields) => {
          await updateVinyl(v.id, fields);
        }, true).catch(() => {});
        retriedCount++;
      }
    }

    const games = await getAllGames();
    for (const g of games) {
      if (g.localizationFailed) {
        g.localizationFailed = false;
        queueLocalization('games', g, async (fields) => {
          await updateGame(g.id, fields);
        }, true).catch(() => {});
        retriedCount++;
      }
    }

    res.json({
      success: true,
      message: `Reset failure flags and queued ${retriedCount} items for retry.`,
      retriedCount,
      queue: getQueueStatus(),
    });
  });

  // Download ZIP Archive of All Optimized Images (Owner Only)
  app.get('/api/media/download-archive', requireAuth, requireAdmin, async (_req: Request, res: Response) => {
    try {
      const mediaBaseDir = path.resolve(process.cwd(), 'public', 'media');
      const [vinyls, games] = await Promise.all([getAllVinyls(), getAllGames()]);
      const books = getBooksCache();

      type ArchiveWorkItem = {
        collection: MediaCollectionName;
        folder: 'book' | 'vinyl' | 'game';
        item: any;
        nameParts: Array<string | undefined | null>;
        updateCallback: (fields: any) => Promise<void>;
      };

      const allItems: ArchiveWorkItem[] = [
        ...books.map((b) => ({
          collection: 'books' as MediaCollectionName,
          folder: 'book' as const,
          item: b,
          nameParts: [b.author, b.title],
          updateCallback: async (fields: any) => {
            await updateBookDocument(b.id, fields);
          },
        })),
        ...vinyls.map((v) => ({
          collection: 'vinyls' as MediaCollectionName,
          folder: 'vinyl' as const,
          item: v,
          nameParts: [v.artist, v.title],
          updateCallback: async (fields: any) => {
            await updateVinyl(v.id, fields);
          },
        })),
        ...games.map((g) => ({
          collection: 'games' as MediaCollectionName,
          folder: 'game' as const,
          item: g,
          nameParts: [g.title],
          updateCallback: async (fields: any) => {
            await updateGame(g.id, fields);
          },
        })),
      ];

      const missingFetchTasks: Array<() => Promise<void>> = [];
      for (const entry of allItems) {
        const safeId = path.basename(String(entry.item.id || ''));
        if (!safeId) continue;
        const expectedPath = path.resolve(mediaBaseDir, entry.collection, `${safeId}.webp`);
        if (!expectedPath.startsWith(mediaBaseDir + path.sep)) continue;

        if (!fs.existsSync(expectedPath)) {
          const sourceUrl = (entry.item.externalCoverUrl || entry.item.coverUrl || '').trim();
          if (sourceUrl) {
            missingFetchTasks.push(async () => {
              try {
                await getOrGenerateLocalMedia(entry.collection, entry.item, entry.updateCallback);
              } catch (err: any) {
                console.warn(`[MediaArchive] Could not fetch missing cover for ${entry.collection}/${safeId}:`, err?.message || err);
              }
            });
          }
        }
      }

      if (missingFetchTasks.length > 0) {
        console.log(`[MediaArchive] Fetching ${missingFetchTasks.length} missing covers before creating ZIP archive...`);
        await runTasksWithConcurrency(missingFetchTasks, 4);
      }

      const usedNames = new Set<string>();
      const filesToArchive: Array<{ filePath: string; entryName: string }> = [];

      for (const entry of allItems) {
        const safeId = path.basename(String(entry.item.id || ''));
        if (!safeId) continue;
        const resolvedFilePath = path.resolve(mediaBaseDir, entry.collection, `${safeId}.webp`);
        if (!resolvedFilePath.startsWith(mediaBaseDir + path.sep)) continue;

        if (fs.existsSync(resolvedFilePath)) {
          const entryName = buildUniqueArchiveEntryName(entry.folder, entry.nameParts, safeId, usedNames);
          filesToArchive.push({ filePath: resolvedFilePath, entryName });
        }
      }

      if (filesToArchive.length === 0) {
        return res.status(404).json({ error: 'No cover images are currently available to archive.' });
      }

      const archiveFilename = `home_collection_images_${getTodayString()}.zip`;
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${archiveFilename}"`);
      res.setHeader('X-Archive-File-Count', String(filesToArchive.length));
      res.setHeader('Cache-Control', 'no-store');

      const archiverMod: any = await import('archiver');
      const archive =
        typeof archiverMod.ZipArchive === 'function'
          ? new archiverMod.ZipArchive({ store: true })
          : (archiverMod.default || archiverMod)('zip', { store: true });

      archive.on('warning', (warnErr: any) => {
        console.warn('[MediaArchive] Archiver warning:', warnErr?.message || warnErr);
      });

      archive.on('error', (archErr: any) => {
        console.error('[MediaArchive] Archiver error:', archErr);
        if (!res.headersSent) {
          res.status(500).json({ error: 'Failed to generate image archive.' });
        } else {
          res.end();
        }
      });

      archive.pipe(res);

      for (const fileEntry of filesToArchive) {
        archive.file(fileEntry.filePath, { name: fileEntry.entryName });
      }

      await archive.finalize();
    } catch (err: any) {
      console.error('[MediaArchive] Failed to build archive:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed to prepare image archive: ' + (err?.message || 'Unknown error') });
      }
    }
  });
}
