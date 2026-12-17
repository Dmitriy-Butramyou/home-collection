import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'path';
import { closePool } from './src/lib/db';
import { runMigrations } from './src/lib/migrate';
import { ensureUploadsDirAccessible } from './src/lib/uploads';
import {
  enforceGuestReadOnly,
  registerAuthRoutes,
  startSessionPruneTimer,
  syncConfiguredAdmins,
} from './src/server/auth';
import { registerAdminRoutes } from './src/server/admin';
import { registerFamilyRoutes } from './src/server/families';
import { registerGuestRoutes } from './src/server/guests';
import { registerCollectionRoutes } from './src/server/collections';
import { registerItemRoutes } from './src/server/items';
import { registerUploadRoutes } from './src/server/uploads';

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

// Global defense-in-depth read-only enforcement for Guest sessions
app.use(enforceGuestReadOnly);

app.get('/favicon.ico', (_req: Request, res: Response) => {
  res.sendFile(path.join(process.cwd(), 'public', 'favicon.svg'), {
    headers: { 'Content-Type': 'image/svg+xml' },
  });
});

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

// Register modular domain routes
registerAuthRoutes(app);
registerAdminRoutes(app);
registerFamilyRoutes(app);
registerGuestRoutes(app);
registerCollectionRoutes(app);
registerItemRoutes(app);
registerUploadRoutes(app);

// Return JSON 404 for unknown API routes (never fall through to SPA HTML)
app.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

async function startServer(): Promise<void> {
  try {
    const applied = await runMigrations();
    if (applied.length > 0) {
      console.log(`[DB] Applied migrations: ${applied.join(', ')}`);
    }
    await syncConfiguredAdmins();
  } catch (err) {
    console.error('[DB] Failed to run migrations on startup:', err);
    process.exit(1);
  }

  const uploadsStatus = await ensureUploadsDirAccessible();
  if (uploadsStatus.writable) {
    console.log(`[Uploads] Volume storage ready at ${uploadsStatus.dir}`);
  }

  startSessionPruneTimer();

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

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });

  const shutdown = async () => {
    server.close(async () => {
      await closePool().catch(() => {});
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer();
