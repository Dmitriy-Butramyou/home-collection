import type { Express, Request, Response } from 'express';
import {
  getAllGames,
  getGameById,
  addGame,
  updateGame,
  deleteGame,
  lookupBoardGameCoverAndInfo,
  exportGamesCsv,
  getGamesVersion,
  type Game,
} from '../lib/gameServer';
import { saveInlineImageUpload, type MediaCollectionName } from '../lib/mediaOptimizationService';
import { isSafeCoverUrl } from '../lib/security';
import {
  requireAuth,
  requireAdmin,
  enforceLookupRateLimit,
  type AuthenticatedRequest,
} from './auth';

export interface GameRouteDeps {
  triggerLocalizationIfOwner: (role: string | undefined, col: MediaCollectionName, item: unknown) => void;
  batchTriggerLocalizationIfOwner: (role: string | undefined, col: MediaCollectionName, items: unknown[], limit?: number) => void;
}

export function registerGameRoutes(app: Express, deps: GameRouteDeps): void {
  const { triggerLocalizationIfOwner, batchTriggerLocalizationIfOwner } = deps;

  // Get all board games (cache-first with 5-minute TTL + ETag 304 support)
  app.get('/api/games', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const role = req.user?.role || 'member';
    const forceRefresh = req.query.refresh === '1';
    try {
      const list = await getAllGames(forceRefresh);

      const etag = `W/"games-v${getGamesVersion()}"`;
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'private, no-cache');
      if (req.headers['if-none-match'] === etag) {
        return res.status(304).end();
      }

      batchTriggerLocalizationIfOwner(role, 'games', list);
      res.json(list);
    } catch (err: any) {
      console.error('Error fetching games:', err);
      res.status(500).json({ error: 'Failed to fetch board games: ' + err.message });
    }
  });

  // Export games collection as CSV (Owner only)
  app.get('/api/games/export-csv', requireAuth, requireAdmin, async (_req: Request, res: Response) => {
    try {
      const { csv, count } = await exportGamesCsv();
      const today = new Date().toISOString().split('T')[0];
      const filename = `board_games_${today}.csv`;

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Games-Count', String(count));
      res.status(200).send(csv);
    } catch (err: any) {
      console.error('Error exporting games CSV:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // Automated board game cover & metadata lookup
  app.post('/api/games/lookup-cover', requireAuth, enforceLookupRateLimit, async (req: Request, res: Response) => {
    try {
      const { title } = req.body || {};
      if (typeof title !== 'string' || !title.trim()) {
        return res.status(400).json({ error: 'Title is required' });
      }
      const result = await lookupBoardGameCoverAndInfo(title.trim());
      res.json(result || {});
    } catch (err: any) {
      console.error('Error in board game lookup:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // Get single board game
  app.get('/api/games/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const role = req.user?.role;
    try {
      const game = await getGameById(req.params.id);
      if (!game) {
        return res.status(404).json({ error: 'Game not found' });
      }
      triggerLocalizationIfOwner(role, 'games', game);
      res.json(game);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Add new board game
  app.post('/api/games', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const role = req.user?.role;
    try {
      const { title, minPlayers, maxPlayers, playingTime, coverUrl, description } = req.body || {};
      if (typeof title !== 'string' || !title.trim()) {
        return res.status(400).json({ error: 'Title is required' });
      }

      const minP = Number(minPlayers !== undefined ? minPlayers : 1);
      const maxP = Number(maxPlayers !== undefined ? maxPlayers : 4);
      if (isNaN(minP) || isNaN(maxP)) {
        return res.status(400).json({ error: 'Player counts must be numbers' });
      }
      if (maxP < minP) {
        return res.status(400).json({ error: 'Max players must be equal to or greater than min players' });
      }

      const time = Number(playingTime !== undefined ? playingTime : 30);
      if (!Number.isInteger(time) || time <= 0) {
        return res.status(400).json({ error: 'Average playing time must be an integer greater than 0' });
      }

      const trimmedCover = typeof coverUrl === 'string' ? coverUrl.trim() : '';
      if (trimmedCover && !isSafeCoverUrl(trimmedCover, { allowDataImage: true })) {
        return res.status(400).json({ error: 'Invalid cover URL. Must be an external HTTP(S) URL or uploaded image.' });
      }

      const gameId = `game_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      let resolvedCoverUrl = trimmedCover;
      let resolvedExternalCover: string | null = trimmedCover || null;
      let resolvedLocalCoverPath: string | null = null;

      if (trimmedCover.startsWith('data:image/')) {
        try {
          const savedPath = await saveInlineImageUpload('games', gameId, trimmedCover);
          if (savedPath) {
            resolvedCoverUrl = savedPath;
            resolvedExternalCover = null;
            resolvedLocalCoverPath = savedPath;
          }
        } catch (imgErr: any) {
          return res.status(400).json({ error: `Invalid uploaded image: ${imgErr?.message || 'Processing failed'}` });
        }
      }

      const created = await addGame({
        id: gameId,
        title: title.trim(),
        minPlayers: minP,
        maxPlayers: maxP,
        playingTime: time,
        coverUrl: resolvedCoverUrl,
        externalCoverUrl: resolvedExternalCover,
        localCoverPath: resolvedLocalCoverPath,
        description: typeof description === 'string' ? description.trim() : '',
      });

      if (created.externalCoverUrl) {
        triggerLocalizationIfOwner(role, 'games', created);
      }

      res.status(201).json(created);
    } catch (err: any) {
      console.error('Error creating game:', err);
      res.status(500).json({ error: 'Failed to create game: ' + err.message });
    }
  });

  // Update board game (explicit allowlist + validation)
  app.put('/api/games/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const role = req.user?.role;
    try {
      const existing = await getGameById(req.params.id);
      if (!existing) {
        return res.status(404).json({ error: 'Game not found' });
      }

      const { title, minPlayers, maxPlayers, playingTime, coverUrl, description } = req.body || {};
      const sanitizedUpdates: Partial<Omit<Game, 'id' | 'createdAt'>> = {};

      if (title !== undefined) {
        const trimmedTitle = String(title).trim();
        if (!trimmedTitle) {
          return res.status(400).json({ error: 'Title cannot be empty' });
        }
        sanitizedUpdates.title = trimmedTitle;
      }

      const nextMin = minPlayers !== undefined ? Number(minPlayers) : existing.minPlayers;
      const nextMax = maxPlayers !== undefined ? Number(maxPlayers) : existing.maxPlayers;
      if (isNaN(nextMin) || isNaN(nextMax) || nextMin < 1) {
        return res.status(400).json({ error: 'Player counts must be valid positive numbers' });
      }
      if (nextMax < nextMin) {
        return res.status(400).json({ error: 'Max players must be equal to or greater than min players' });
      }
      if (minPlayers !== undefined) sanitizedUpdates.minPlayers = nextMin;
      if (maxPlayers !== undefined) sanitizedUpdates.maxPlayers = nextMax;

      if (playingTime !== undefined) {
        const nextTime = Number(playingTime);
        if (!Number.isInteger(nextTime) || nextTime <= 0) {
          return res.status(400).json({ error: 'Average playing time must be an integer greater than 0' });
        }
        sanitizedUpdates.playingTime = nextTime;
      }

      if (coverUrl !== undefined) {
        const trimmedCover = String(coverUrl).trim();
        if (trimmedCover && !isSafeCoverUrl(trimmedCover, { allowDataImage: true })) {
          return res.status(400).json({ error: 'Invalid cover URL. Must be an external HTTP(S) URL or uploaded image.' });
        }
        if (trimmedCover.startsWith('data:image/')) {
          try {
            const savedPath = await saveInlineImageUpload('games', existing.id, trimmedCover);
            if (savedPath) {
              sanitizedUpdates.coverUrl = savedPath;
              sanitizedUpdates.externalCoverUrl = null;
              sanitizedUpdates.localCoverPath = savedPath;
              sanitizedUpdates.localizationFailed = false;
            }
          } catch (imgErr: any) {
            return res.status(400).json({ error: `Invalid uploaded image: ${imgErr?.message || 'Processing failed'}` });
          }
        } else {
          sanitizedUpdates.coverUrl = trimmedCover;
        }
      }

      if (description !== undefined) {
        sanitizedUpdates.description = String(description).trim();
      }

      const updated = await updateGame(req.params.id, sanitizedUpdates);
      if (!updated) {
        return res.status(404).json({ error: 'Game not found' });
      }

      if (updated.externalCoverUrl && !updated.localCoverPath) {
        triggerLocalizationIfOwner(role, 'games', updated);
      }

      res.json(updated);
    } catch (err: any) {
      console.error(`Error updating game ${req.params.id}:`, err);
      res.status(500).json({ error: 'Failed to update game: ' + err.message });
    }
  });

  // Delete board game
  app.delete('/api/games/:id', requireAuth, async (req: Request, res: Response) => {
    try {
      await deleteGame(req.params.id);
      res.json({ success: true, message: 'Game deleted.' });
    } catch (err: any) {
      res.status(500).json({ error: 'Failed to delete game: ' + err.message });
    }
  });
}
