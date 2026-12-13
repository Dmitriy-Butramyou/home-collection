import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'path';
import { initializeMediaStorage } from './src/lib/mediaOptimizationService';
import { syncVinylsWithFirestore } from './src/lib/vinylServer';
import { syncGamesWithFirestore } from './src/lib/gameServer';
import {
  loadAuthData,
  syncAuthWithFirestore,
  startSessionPruneTimer,
  registerAuthRoutes,
} from './src/server/auth';
import {
  loadBooks,
  syncBooksWithFirestore,
  registerBookRoutes,
} from './src/server/books';
import { registerVinylRoutes } from './src/server/vinyls';
import { registerGameRoutes } from './src/server/games';
import {
  triggerLocalizationIfOwner,
  batchTriggerLocalizationIfOwner,
  warmMissingMedia,
  registerMediaRoutes,
} from './src/server/media';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.disable('x-powered-by');
app.set('trust proxy', 1);

// Baseline HTTP security headers
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=(self)');
  next();
});

app.use(express.json({ limit: '15mb' }));

// Ensure public/media subdirectories exist on startup
initializeMediaStorage();

// Load local disk caches & start periodic expired session pruning
loadAuthData();
loadBooks();
startSessionPruneTimer();

app.get('/favicon.ico', (_req: Request, res: Response) => {
  res.sendFile(path.join(process.cwd(), 'public', 'favicon.svg'), {
    headers: { 'Content-Type': 'image/svg+xml' },
  });
});

// Register domain API & media routes
const localizationDeps = {
  triggerLocalizationIfOwner,
  batchTriggerLocalizationIfOwner,
};

registerAuthRoutes(app);
registerBookRoutes(app, localizationDeps);
registerVinylRoutes(app, localizationDeps);
registerGameRoutes(app, localizationDeps);
registerMediaRoutes(app);

// Return JSON 404 for unknown API routes (never fall through to SPA HTML)
app.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

async function initialCloudSync(): Promise<void> {
  const syncPromise = Promise.allSettled([
    syncAuthWithFirestore(),
    syncBooksWithFirestore(),
    syncVinylsWithFirestore(),
    syncGamesWithFirestore(),
  ]);

  // Wait up to 5 seconds so startup sync finishes before serving requests, without stalling offline boots
  await Promise.race([
    syncPromise,
    new Promise((resolve) => setTimeout(resolve, 5000)),
  ]);

  // Warm missing media covers asynchronously after sync completes
  syncPromise
    .then(() => {
      warmMissingMedia('books').catch(console.error);
      warmMissingMedia('vinyls').catch(console.error);
      warmMissingMedia('games').catch(console.error);
    })
    .catch(console.error);
}

async function startServer(): Promise<void> {
  await initialCloudSync();

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
