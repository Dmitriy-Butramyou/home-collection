import fs from 'fs';
import type { Express, Request, Response } from 'express';
import {
  isSafeCacheFilename,
  isSafeMediaFilename,
  isUuid,
  resolveConfinedPath,
} from '../lib/security';
import { getUploadsDir, saveUploadedImage } from '../lib/uploads';
import { requireUser, type UserPrincipal } from './auth';
import { assertCanModifyCollection, HttpError } from './collections';

export function registerUploadRoutes(app: Express): void {
  // POST /api/uploads/:collectionId
  app.post('/api/uploads/:collectionId', requireUser, async (req: Request, res: Response) => {
    try {
      const user = req.authPrincipal as UserPrincipal;
      const collectionId = req.params.collectionId;
      await assertCanModifyCollection(user, collectionId);

      const dataUrl =
        typeof req.body?.dataUrl === 'string'
          ? req.body.dataUrl
          : typeof req.body?.imageDataUrl === 'string'
            ? req.body.imageDataUrl
            : '';

      if (!dataUrl) {
        res.status(400).json({ error: 'Image dataUrl is required.' });
        return;
      }

      const url = await saveUploadedImage(collectionId, dataUrl);
      res.status(201).json({ url });
    } catch (err) {
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      const message = err instanceof Error ? err.message : 'Failed to upload image.';
      res.status(400).json({ error: message });
    }
  });

  // GET /uploads/:collectionId/cache/:filename
  app.get('/uploads/:collectionId/cache/:filename', (req: Request, res: Response) => {
    const { collectionId, filename } = req.params;
    if (!isUuid(collectionId) || !isSafeCacheFilename(filename)) {
      res.status(400).json({ error: 'Invalid cached cover path.' });
      return;
    }

    const confinedPath = resolveConfinedPath(getUploadsDir(), collectionId, 'cache', filename);
    if (!confinedPath) {
      res.status(400).json({ error: 'Invalid cached cover path.' });
      return;
    }

    if (!fs.existsSync(confinedPath)) {
      res.status(404).json({ error: 'Cached cover not found.' });
      return;
    }

    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(confinedPath);
  });

  // GET /uploads/:collectionId/:filename
  app.get('/uploads/:collectionId/:filename', (req: Request, res: Response) => {
    const { collectionId, filename } = req.params;
    if (!isUuid(collectionId) || !isSafeMediaFilename(filename)) {
      res.status(400).json({ error: 'Invalid upload path.' });
      return;
    }

    const confinedPath = resolveConfinedPath(getUploadsDir(), collectionId, filename);
    if (!confinedPath) {
      res.status(400).json({ error: 'Invalid upload path.' });
      return;
    }

    if (!fs.existsSync(confinedPath)) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }

    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(confinedPath);
  });
}
