import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { getPool, closePool } from './db';

const DEFAULT_MIGRATIONS_DIR = path.resolve(process.cwd(), 'migrations');

export async function runMigrations(migrationsDir = DEFAULT_MIGRATIONS_DIR): Promise<string[]> {
  const pool = getPool();
  const client = await pool.connect();
  const appliedNow: string[] = [];

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    if (!fs.existsSync(migrationsDir)) {
      return appliedNow;
    }

    const files = fs
      .readdirSync(migrationsDir)
      .filter((name) => name.endsWith('.sql'))
      .sort((a, b) => a.localeCompare(b));

    const existingResult = await client.query<{ filename: string }>(
      'SELECT filename FROM schema_migrations'
    );
    const alreadyApplied = new Set(existingResult.rows.map((r) => r.filename));

    for (const filename of files) {
      if (alreadyApplied.has(filename)) continue;

      const fullPath = path.join(migrationsDir, filename);
      const sql = fs.readFileSync(fullPath, 'utf-8');

      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [filename]);
        await client.query('COMMIT');
        appliedNow.push(filename);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(
          `Migration "${filename}" failed: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    return appliedNow;
  } finally {
    client.release();
  }
}

// Allow running directly via `npm run db:migrate` (`tsx src/lib/migrate.ts`)
const isDirectExecution =
  typeof process !== 'undefined' &&
  typeof process.argv[1] === 'string' &&
  /[/\\]migrate\.(ts|js|cjs|mjs)$/.test(path.resolve(process.argv[1]));

if (isDirectExecution) {
  runMigrations()
    .then(async (applied) => {
      if (applied.length === 0) {
        console.log('[DB] Schema is up to date (no pending migrations).');
      } else {
        console.log(`[DB] Applied migrations: ${applied.join(', ')}`);
      }
      await closePool();
    })
    .catch(async (err) => {
      console.error('[DB] Migration error:', err);
      await closePool().catch(() => {});
      process.exit(1);
    });
}
