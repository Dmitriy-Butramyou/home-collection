import type { Express, Request, Response, NextFunction } from 'express';
import { query } from '../lib/db';
import {
  createRateLimiter,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPasswordWithStatus,
} from '../lib/security';

export interface UserPrincipal {
  type: 'user';
  userId: string;
  email: string;
  username: string;
  displayName: string;
  tokenHash: string;
}

export interface GuestPrincipal {
  type: 'guest';
  guestId: string;
  username: string;
  displayName: string;
  ownerUserId: string;
  familyId: string | null;
  tokenHash: string;
}

export type AuthPrincipal = UserPrincipal | GuestPrincipal;

declare global {
  namespace Express {
    interface Request {
      authPrincipal?: AuthPrincipal;
    }
  }
}

export interface PublicPrincipal {
  type: 'user' | 'guest';
  id: string;
  email?: string;
  username: string;
  displayName: string;
  familyId?: string | null;
}

export function toPublicPrincipal(principal: AuthPrincipal): PublicPrincipal {
  if (principal.type === 'user') {
    return {
      type: 'user',
      id: principal.userId,
      email: principal.email,
      username: principal.username,
      displayName: principal.displayName,
    };
  }
  return {
    type: 'guest',
    id: principal.guestId,
    username: principal.username,
    displayName: principal.displayName,
    familyId: principal.familyId,
  };
}

const SESSION_STANDARD_MS = 24 * 60 * 60 * 1000; // 24 hours
const SESSION_REMEMBER_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxAttempts: 40,
});

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_REGEX = /^[a-z0-9][a-z0-9_.-]{1,30}[a-z0-9]$|^[a-z0-9]{2,32}$/;

function getClientKey(req: Request, scope: string): string {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  return `${scope}:${ip}`;
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1].trim() : null;
}

export async function createSession(
  principalType: 'user' | 'guest',
  principalId: string,
  rememberMe = false
): Promise<string> {
  const rawToken = generateSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const ttlMs = principalType === 'user' && rememberMe ? SESSION_REMEMBER_MS : SESSION_STANDARD_MS;
  const expiresAt = new Date(Date.now() + ttlMs);

  if (principalType === 'user') {
    await query(
      `INSERT INTO sessions (token_hash, principal_type, user_id, guest_id, expires_at)
       VALUES ($1, 'user', $2, NULL, $3)`,
      [tokenHash, principalId, expiresAt]
    );
  } else {
    await query(
      `INSERT INTO sessions (token_hash, principal_type, user_id, guest_id, expires_at)
       VALUES ($1, 'guest', NULL, $2, $3)`,
      [tokenHash, principalId, expiresAt]
    );
  }

  return rawToken;
}

export async function resolvePrincipalFromToken(rawToken: string): Promise<AuthPrincipal | null> {
  if (!rawToken || rawToken.length < 16 || rawToken.length > 256) return null;
  const tokenHash = hashSessionToken(rawToken);

  const res = await query<{
    token_hash: string;
    principal_type: 'user' | 'guest';
    user_id: string | null;
    user_email: string | null;
    user_username: string | null;
    user_display_name: string | null;
    guest_id: string | null;
    guest_username: string | null;
    guest_display_name: string | null;
    guest_owner_user_id: string | null;
    guest_family_id: string | null;
    guest_is_active: boolean | null;
  }>(
    `SELECT
       s.token_hash,
       s.principal_type,
       u.id AS user_id,
       u.email AS user_email,
       u.username AS user_username,
       u.display_name AS user_display_name,
       g.id AS guest_id,
       g.username AS guest_username,
       g.display_name AS guest_display_name,
       g.owner_user_id AS guest_owner_user_id,
       g.family_id AS guest_family_id,
       g.is_active AS guest_is_active
     FROM sessions s
     LEFT JOIN users u ON s.user_id = u.id
     LEFT JOIN guest_accounts g ON s.guest_id = g.id
     WHERE s.token_hash = $1 AND s.expires_at > NOW()`,
    [tokenHash]
  );

  const row = res.rows[0];
  if (!row) return null;

  if (row.principal_type === 'user' && row.user_id && row.user_email && row.user_username && row.user_display_name) {
    return {
      type: 'user',
      userId: row.user_id,
      email: row.user_email,
      username: row.user_username,
      displayName: row.user_display_name,
      tokenHash: row.token_hash,
    };
  }

  if (
    row.principal_type === 'guest' &&
    row.guest_id &&
    row.guest_username &&
    row.guest_display_name &&
    row.guest_owner_user_id &&
    row.guest_is_active === true
  ) {
    return {
      type: 'guest',
      guestId: row.guest_id,
      username: row.guest_username,
      displayName: row.guest_display_name,
      ownerUserId: row.guest_owner_user_id,
      familyId: row.guest_family_id,
      tokenHash: row.token_hash,
    };
  }

  return null;
}

/**
 * Authenticates any valid User or Guest session via Bearer token.
 * Also enforces strict GET/HEAD-only access for Guest accounts across the API (except logout).
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const principal = await resolvePrincipalFromToken(token);
    if (!principal) {
      res.status(401).json({ error: 'Session is invalid or has expired.' });
      return;
    }

    req.authPrincipal = principal;

    // Enforce strict read-only (GET/HEAD) policy for Guest sessions everywhere except logout
    if (
      principal.type === 'guest' &&
      req.method !== 'GET' &&
      req.method !== 'HEAD' &&
      !(req.method === 'POST' && req.path === '/api/auth/logout')
    ) {
      res.status(403).json({ error: 'Guest accounts have read-only access.' });
      return;
    }

    next();
  } catch (err) {
    console.error('[Auth] Middleware error:', err);
    res.status(500).json({ error: 'Authentication check failed.' });
  }
}

/**
 * Requires an authenticated full User account (explicitly rejects Guests with 403).
 */
export async function requireUser(req: Request, res: Response, next: NextFunction): Promise<void> {
  await requireAuth(req, res, () => {
    if (!req.authPrincipal || req.authPrincipal.type !== 'user') {
      res.status(403).json({ error: 'This action requires a registered user account.' });
      return;
    }
    next();
  });
}

/**
 * Global safety net middleware that blocks any non-GET/HEAD request from a Guest Bearer token
 * even before route matching (except POST /api/auth/logout).
 */
export async function enforceGuestReadOnly(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (
    !req.path.startsWith('/api/') ||
    req.method === 'GET' ||
    req.method === 'HEAD' ||
    req.method === 'OPTIONS' ||
    req.path === '/api/auth/logout' ||
    req.path === '/api/auth/login' ||
    req.path === '/api/auth/register' ||
    req.path === '/api/auth/guest-login'
  ) {
    next();
    return;
  }

  try {
    const token = extractBearerToken(req);
    if (!token) {
      next();
      return;
    }
    const principal = await resolvePrincipalFromToken(token);
    if (principal && principal.type === 'guest') {
      res.status(403).json({ error: 'Guest accounts have read-only access.' });
      return;
    }
    next();
  } catch (err) {
    console.error('[Auth] Guest guard error:', err);
    res.status(500).json({ error: 'Authorization check failed.' });
  }
}

export async function pruneExpiredSessions(): Promise<number> {
  const result = await query('DELETE FROM sessions WHERE expires_at <= NOW()');
  return result.rowCount ?? 0;
}

export function startSessionPruneTimer(intervalMs = 30 * 60 * 1000): NodeJS.Timeout {
  const timer = setInterval(() => {
    pruneExpiredSessions().catch((err) => {
      console.error('[Auth] Failed to prune expired sessions:', err);
    });
  }, intervalMs);
  timer.unref();
  return timer;
}

export async function getBasicUserFamilies(userId: string): Promise<Array<{ id: string; name: string }>> {
  const res = await query<{ id: string; name: string }>(
    `SELECT f.id, f.name
     FROM families f
     JOIN family_members fm ON fm.family_id = f.id
     WHERE fm.user_id = $1
     ORDER BY f.created_at ASC`,
    [userId]
  );
  return res.rows;
}

export function registerAuthRoutes(app: Express): void {
  // POST /api/auth/register
  app.post('/api/auth/register', async (req: Request, res: Response) => {
    const key = getClientKey(req, 'register');
    const limit = authLimiter.check(key);
    if (!limit.allowed) {
      res.status(429).json({
        error: `Too many attempts. Please try again in ${limit.retryAfterSeconds}s.`,
      });
      return;
    }
    authLimiter.record(key);

    try {
      const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const rawUsername =
        typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
      const rawDisplayName =
        typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
      const rememberMe = Boolean(req.body?.rememberMe);

      if (!rawEmail || !EMAIL_REGEX.test(rawEmail) || rawEmail.length > 254) {
        res.status(400).json({ error: 'Please provide a valid email address.' });
        return;
      }
      if (!rawUsername || !USERNAME_REGEX.test(rawUsername)) {
        res.status(400).json({
          error: 'Username must be 2–32 characters using letters, numbers, dots, underscores, or hyphens.',
        });
        return;
      }
      if (!rawDisplayName || rawDisplayName.length > 64) {
        res.status(400).json({ error: 'Display name is required (max 64 characters).' });
        return;
      }
      if (password.length < 6 || password.length > 128) {
        res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
        return;
      }

      const passwordHash = hashPassword(password);

      const inserted = await query<{
        id: string;
        email: string;
        username: string;
        display_name: string;
      }>(
        `INSERT INTO users (email, username, display_name, password_hash)
         VALUES ($1, $2, $3, $4)
         RETURNING id, email, username, display_name`,
        [rawEmail, rawUsername, rawDisplayName, passwordHash]
      );

      const user = inserted.rows[0];
      const token = await createSession('user', user.id, rememberMe);

      res.status(201).json({
        token,
        principal: {
          type: 'user',
          id: user.id,
          email: user.email,
          username: user.username,
          displayName: user.display_name,
        },
        families: [],
      });
    } catch (err: unknown) {
      const pgErr = err as { code?: string; constraint?: string };
      if (pgErr?.code === '23505') {
        if (pgErr.constraint?.includes('email')) {
          res.status(409).json({ error: 'An account with that email already exists.' });
          return;
        }
        if (pgErr.constraint?.includes('username')) {
          res.status(409).json({ error: 'That username is already taken.' });
          return;
        }
        res.status(409).json({ error: 'Email or username is already registered.' });
        return;
      }
      console.error('[Auth] Register error:', err);
      res.status(500).json({ error: 'Failed to create account.' });
    }
  });

  // POST /api/auth/login
  app.post('/api/auth/login', async (req: Request, res: Response) => {
    const key = getClientKey(req, 'login');
    const limit = authLimiter.check(key);
    if (!limit.allowed) {
      res.status(429).json({
        error: `Too many login attempts. Please try again in ${limit.retryAfterSeconds}s.`,
      });
      return;
    }

    try {
      const identifierRaw =
        typeof req.body?.identifier === 'string'
          ? req.body.identifier
          : typeof req.body?.email === 'string'
            ? req.body.email
            : typeof req.body?.username === 'string'
              ? req.body.username
              : '';
      const identifier = identifierRaw.trim().toLowerCase();
      const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
      const rememberMe = Boolean(req.body?.rememberMe);

      if (!identifier || !password) {
        res.status(400).json({ error: 'Email/username and password are required.' });
        return;
      }

      const found = await query<{
        id: string;
        email: string;
        username: string;
        display_name: string;
        password_hash: string;
      }>(
        `SELECT id, email, username, display_name, password_hash
         FROM users
         WHERE LOWER(email) = $1 OR LOWER(username) = $1
         LIMIT 1`,
        [identifier]
      );

      const user = found.rows[0];
      const verifyResult = user
        ? verifyPasswordWithStatus(password, user.password_hash)
        : { valid: false, needsRehash: false };

      if (!user || !verifyResult.valid) {
        authLimiter.record(key);
        res.status(401).json({ error: 'Invalid email/username or password.' });
        return;
      }

      if (verifyResult.needsRehash) {
        await query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [
          hashPassword(password),
          user.id,
        ]);
      }

      authLimiter.reset(key);
      const token = await createSession('user', user.id, rememberMe);
      const families = await getBasicUserFamilies(user.id);

      res.json({
        token,
        principal: {
          type: 'user',
          id: user.id,
          email: user.email,
          username: user.username,
          displayName: user.display_name,
        },
        families,
      });
    } catch (err) {
      console.error('[Auth] Login error:', err);
      res.status(500).json({ error: 'Failed to sign in.' });
    }
  });

  // POST /api/auth/guest-login
  app.post('/api/auth/guest-login', async (req: Request, res: Response) => {
    const key = getClientKey(req, 'guest-login');
    const limit = authLimiter.check(key);
    if (!limit.allowed) {
      res.status(429).json({
        error: `Too many login attempts. Please try again in ${limit.retryAfterSeconds}s.`,
      });
      return;
    }

    try {
      const username =
        typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
      const secret =
        typeof req.body?.password === 'string'
          ? req.body.password.trim()
          : typeof req.body?.pin === 'string'
            ? req.body.pin.trim()
            : '';

      if (!username || !secret) {
        res.status(400).json({ error: 'Guest username and password/PIN are required.' });
        return;
      }

      const found = await query<{
        id: string;
        username: string;
        display_name: string;
        password_hash: string;
        family_id: string | null;
        is_active: boolean;
      }>(
        `SELECT id, username, display_name, password_hash, family_id, is_active
         FROM guest_accounts
         WHERE LOWER(username) = $1
         LIMIT 1`,
        [username]
      );

      const guest = found.rows[0];
      const verifyResult =
        guest && guest.is_active
          ? verifyPasswordWithStatus(secret, guest.password_hash)
          : { valid: false, needsRehash: false };

      if (!guest || !guest.is_active || !verifyResult.valid) {
        authLimiter.record(key);
        res.status(401).json({ error: 'Invalid guest credentials or account disabled.' });
        return;
      }

      if (verifyResult.needsRehash) {
        await query(
          'UPDATE guest_accounts SET password_hash = $1, updated_at = NOW() WHERE id = $2',
          [hashPassword(secret), guest.id]
        );
      }

      authLimiter.reset(key);
      const token = await createSession('guest', guest.id, false);

      res.json({
        token,
        principal: {
          type: 'guest',
          id: guest.id,
          username: guest.username,
          displayName: guest.display_name,
          familyId: guest.family_id,
        },
        families: [],
      });
    } catch (err) {
      console.error('[Auth] Guest login error:', err);
      res.status(500).json({ error: 'Failed to sign in as guest.' });
    }
  });

  // GET /api/auth/me
  app.get('/api/auth/me', requireAuth, async (req: Request, res: Response) => {
    try {
      const principal = req.authPrincipal!;
      const families =
        principal.type === 'user' ? await getBasicUserFamilies(principal.userId) : [];

      res.json({
        principal: toPublicPrincipal(principal),
        families,
      });
    } catch (err) {
      console.error('[Auth] /me error:', err);
      res.status(500).json({ error: 'Failed to load profile.' });
    }
  });

  // POST /api/auth/logout
  app.post('/api/auth/logout', requireAuth, async (req: Request, res: Response) => {
    try {
      await query('DELETE FROM sessions WHERE token_hash = $1', [req.authPrincipal!.tokenHash]);
      res.json({ ok: true });
    } catch (err) {
      console.error('[Auth] Logout error:', err);
      res.status(500).json({ error: 'Failed to sign out.' });
    }
  });
}
