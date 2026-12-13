import type { Express, Request, Response } from 'express';
import {
  getAllVinyls,
  getVinylById,
  addVinyl,
  updateVinyl,
  deleteVinyl,
  findAlbumCover,
  exportVinylsCsv,
  getVinylsVersion,
  type Vinyl,
} from '../lib/vinylServer';
import { saveInlineImageUpload, type MediaCollectionName } from '../lib/mediaOptimizationService';
import { isSafeCoverUrl } from '../lib/security';
import {
  requireAuth,
  requireAdmin,
  enforceLookupRateLimit,
  type AuthenticatedRequest,
} from './auth';

export function sanitizeVinylForRole(vinyl: Vinyl, role?: string): Partial<Vinyl> {
  if (role === 'guest') {
    const copy: Partial<Vinyl> = { ...vinyl };
    delete copy.price;
    return copy;
  }
  return vinyl;
}

export interface VinylRouteDeps {
  triggerLocalizationIfOwner: (role: string | undefined, col: MediaCollectionName, item: unknown) => void;
  batchTriggerLocalizationIfOwner: (role: string | undefined, col: MediaCollectionName, items: unknown[], limit?: number) => void;
}

export function registerVinylRoutes(app: Express, deps: VinylRouteDeps): void {
  const { triggerLocalizationIfOwner, batchTriggerLocalizationIfOwner } = deps;

  // Get all vinyl records (cache-first with 5-minute TTL + ETag 304 support)
  app.get('/api/vinyls', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const role = req.user?.role || 'member';
    const forceRefresh = req.query.refresh === '1';
    try {
      const list = await getAllVinyls(forceRefresh);

      const etag = `W/"vinyls-${role}-v${getVinylsVersion()}"`;
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'private, no-cache');
      if (req.headers['if-none-match'] === etag) {
        return res.status(304).end();
      }

      batchTriggerLocalizationIfOwner(role, 'vinyls', list);
      res.json(list.map((v) => sanitizeVinylForRole(v, role)));
    } catch (err: any) {
      console.error('Error fetching vinyls:', err);
      res.status(500).json({ error: 'Failed to fetch vinyl collection: ' + err.message });
    }
  });

  // Get vinyl collection statistics (total count, investment sum, avg price)
  app.get('/api/vinyls/stats', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const isGuest = req.user?.role === 'guest';
    try {
      const list = await getAllVinyls();
      const totalCount = list.length;

      if (isGuest) {
        return res.json({ totalCount });
      }

      const totalInvestment = list.reduce((sum, v) => sum + (Number(v.price) || 0), 0);
      const pricedCount = list.filter((v) => v.price !== null && v.price !== undefined).length;
      const averagePrice = pricedCount > 0 ? totalInvestment / pricedCount : 0;

      res.json({
        totalCount,
        totalInvestment,
        pricedCount,
        averagePrice,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Export Vinyl Collection as CSV (Owner only)
  app.get('/api/vinyls/export-csv', requireAuth, requireAdmin, async (_req: Request, res: Response) => {
    try {
      const { csv, count, totalSpent } = await exportVinylsCsv();
      const today = new Date().toISOString().split('T')[0];
      const filename = `vinyl_collection_${today}.csv`;

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Vinyls-Count', String(count));
      res.setHeader('X-Total-Spent', totalSpent.toFixed(2));
      res.status(200).send(csv);
    } catch (err: any) {
      console.error('Error exporting vinyl CSV:', err);
      res.status(500).json({ error: 'Failed to export vinyls: ' + err.message });
    }
  });

  // Get single vinyl record
  app.get('/api/vinyls/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const role = req.user?.role;
    try {
      const item = await getVinylById(req.params.id);
      if (!item) {
        return res.status(404).json({ error: 'Vinyl record not found' });
      }
      triggerLocalizationIfOwner(role, 'vinyls', item);
      res.json(sanitizeVinylForRole(item, role));
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Search album cover art via music metadata API (iTunes + MusicBrainz)
  app.post('/api/vinyls/lookup-cover', requireAuth, enforceLookupRateLimit, async (req: Request, res: Response) => {
    const { artist = '', title = '' } = req.body || {};
    if (!artist && !title) {
      return res.status(400).json({ error: 'Artist and Album Title are required to search artwork.' });
    }
    try {
      const coverUrl = await findAlbumCover(String(artist), String(title));
      res.json({ coverUrl });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Add new vinyl record
  app.post('/api/vinyls', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const role = req.user?.role;
    const { artist, title, price, coverUrl, dateAdded } = req.body || {};

    if (typeof artist !== 'string' || !artist.trim() || typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({ error: 'Artist and Album Title are mandatory.' });
    }

    const trimmedCover = typeof coverUrl === 'string' ? coverUrl.trim() : '';
    if (trimmedCover && !isSafeCoverUrl(trimmedCover, { allowDataImage: true })) {
      return res.status(400).json({ error: 'Invalid cover URL. Must be an external HTTP(S) URL or uploaded image.' });
    }

    try {
      const vinylId = 'vinyl_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
      let resolvedCoverUrl = trimmedCover;
      let resolvedExternalCover: string | null = trimmedCover || null;
      let resolvedLocalCoverPath: string | null = null;

      if (trimmedCover.startsWith('data:image/')) {
        try {
          const savedPath = await saveInlineImageUpload('vinyls', vinylId, trimmedCover);
          if (savedPath) {
            resolvedCoverUrl = savedPath;
            resolvedExternalCover = null;
            resolvedLocalCoverPath = savedPath;
          }
        } catch (imgErr: any) {
          return res.status(400).json({ error: `Invalid uploaded image: ${imgErr?.message || 'Processing failed'}` });
        }
      }

      const parsedPrice =
        price !== undefined && price !== null && price !== ''
          ? Number(String(price).replace(',', '.'))
          : null;

      const created = await addVinyl({
        id: vinylId,
        artist: artist.trim(),
        title: title.trim(),
        price: isNaN(parsedPrice as number) ? null : parsedPrice,
        coverUrl: resolvedCoverUrl,
        externalCoverUrl: resolvedExternalCover,
        localCoverPath: resolvedLocalCoverPath,
        dateAdded: typeof dateAdded === 'string' && dateAdded.trim() ? dateAdded.trim() : undefined,
      });

      if (created.externalCoverUrl) {
        triggerLocalizationIfOwner(role, 'vinyls', created);
      }

      res.status(201).json(created);
    } catch (err: any) {
      console.error('Error creating vinyl:', err);
      res.status(500).json({ error: 'Failed to create vinyl: ' + err.message });
    }
  });

  // Update vinyl record
  app.put('/api/vinyls/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const role = req.user?.role;
    const { artist, title, price, coverUrl, dateAdded } = req.body || {};

    try {
      const updates: Partial<Pick<Vinyl, 'artist' | 'title' | 'price' | 'coverUrl' | 'externalCoverUrl' | 'localCoverPath' | 'localizationFailed' | 'dateAdded'>> = {};
      if (artist !== undefined) updates.artist = String(artist).trim();
      if (title !== undefined) updates.title = String(title).trim();
      if (coverUrl !== undefined) {
        const trimmedCover = String(coverUrl).trim();
        if (trimmedCover && !isSafeCoverUrl(trimmedCover, { allowDataImage: true })) {
          return res.status(400).json({ error: 'Invalid cover URL. Must be an external HTTP(S) URL or uploaded image.' });
        }
        if (trimmedCover.startsWith('data:image/')) {
          try {
            const savedPath = await saveInlineImageUpload('vinyls', req.params.id, trimmedCover);
            if (savedPath) {
              updates.coverUrl = savedPath;
              updates.externalCoverUrl = null;
              updates.localCoverPath = savedPath;
              updates.localizationFailed = false;
            }
          } catch (imgErr: any) {
            return res.status(400).json({ error: `Invalid uploaded image: ${imgErr?.message || 'Processing failed'}` });
          }
        } else {
          updates.coverUrl = trimmedCover;
        }
      }
      if (dateAdded !== undefined) updates.dateAdded = String(dateAdded).trim();
      if (price !== undefined) {
        if (price === null || price === '') {
          updates.price = null;
        } else {
          const num = Number(String(price).replace(',', '.'));
          updates.price = isNaN(num) ? null : num;
        }
      }

      const updated = await updateVinyl(req.params.id, updates);
      if (!updated) {
        return res.status(404).json({ error: 'Vinyl record not found' });
      }

      if (updated.externalCoverUrl && !updated.localCoverPath) {
        triggerLocalizationIfOwner(role, 'vinyls', updated);
      }

      res.json(updated);
    } catch (err: any) {
      console.error(`Error updating vinyl ${req.params.id}:`, err);
      res.status(500).json({ error: 'Failed to update vinyl: ' + err.message });
    }
  });

  // Delete vinyl record
  app.delete('/api/vinyls/:id', requireAuth, async (req: Request, res: Response) => {
    try {
      await deleteVinyl(req.params.id);
      res.json({ success: true, message: 'Vinyl record deleted.' });
    } catch (err: any) {
      res.status(500).json({ error: 'Failed to delete vinyl: ' + err.message });
    }
  });
}
