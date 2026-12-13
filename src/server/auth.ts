import type { Express, Request, Response, NextFunction } from 'express';
import { query, withTransaction } from '../lib/db';
import {
  createRateLimiter,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPasswordWithStatus,
} from '../lib/security';
import { deleteCollectionUploads } from '../lib/uploads';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface UserPrincipal {
  type: 'user';
  userId: string;
  email: string;
  username: string;
  displayName: string;
  isAdmin: boolean;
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
  isAdmin?: boolean;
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
      isAdmin: principal.isAdmin,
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

function getConfiguredAdminIdentifiers(): Set<string> {
  const raw = process.env.ADMIN_USERS || '';
  return new Set(
    raw
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function isConfiguredAdmin(email: string, username: string): boolean {
  const configured = getConfiguredAdminIdentifiers();
  if (configured.size === 0) return false;
  return configured.has(email.trim().toLowerCase()) || configured.has(username.trim().toLowerCase());
}

export async function syncConfiguredAdmins(): Promise<void> {
  const configured = Array.from(getConfiguredAdminIdentifiers());
  if (configured.length === 0) return;

  await query(
    `UPDATE users
     SET is_admin = TRUE,
         approval_status = 'approved',
         approved_at = COALESCE(approved_at, NOW()),
         updated_at = NOW()
     WHERE LOWER(email) = ANY($1::text[])
        OR LOWER(username) = ANY($1::text[])`,
    [configured]
  );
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
    user_is_admin: boolean | null;
    user_approval_status: ApprovalStatus | null;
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
       u.is_admin AS user_is_admin,
       u.approval_status AS user_approval_status,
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

  if (
    row.principal_type === 'user' &&
    row.user_id &&
    row.user_email &&
    row.user_username &&
    row.user_display_name &&
    row.user_approval_status === 'approved'
  ) {
    return {
      type: 'user',
      userId: row.user_id,
      email: row.user_email,
      username: row.user_username,
      displayName: row.user_display_name,
      isAdmin: Boolean(row.user_is_admin),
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
 * Requires an authenticated approved administrator account.
 */
export async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  await requireUser(req, res, () => {
    if (!req.authPrincipal || req.authPrincipal.type !== 'user' || !req.authPrincipal.isAdmin) {
      res.status(403).json({ error: 'Administrator access is required.' });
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

      const existingGuest = await query<{ id: string }>(
        'SELECT id FROM guest_accounts WHERE LOWER(username) = $1 LIMIT 1',
        [rawUsername]
      );
      if (existingGuest.rows.length > 0) {
        res.status(409).json({ error: 'That username is already taken.' });
        return;
      }

      const passwordHash = hashPassword(password);

      const user = await withTransaction(async (client) => {
        // Serialize first-user check so simultaneous registrations cannot both bootstrap admin
        await client.query('SELECT pg_advisory_xact_lock(74829103)');
        const countRes = await client.query<{ count: number }>(
          'SELECT COUNT(*)::int AS count FROM users'
        );
        const isFirstUser = (countRes.rows[0]?.count ?? 0) === 0;
        const configuredAdmin = isConfiguredAdmin(rawEmail, rawUsername);
        const isAdmin = isFirstUser || configuredAdmin;
        const approvalStatus: ApprovalStatus = isAdmin ? 'approved' : 'pending';

        const inserted = await client.query<{
          id: string;
          email: string;
          username: string;
          display_name: string;
          is_admin: boolean;
          approval_status: ApprovalStatus;
        }>(
          `INSERT INTO users (email, username, display_name, password_hash, is_admin, approval_status, approved_at)
           VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $6 = 'approved' THEN NOW() ELSE NULL END)
           RETURNING id, email, username, display_name, is_admin, approval_status`,
          [rawEmail, rawUsername, rawDisplayName, passwordHash, isAdmin, approvalStatus]
        );
        return inserted.rows[0];
      });

      if (user.approval_status !== 'approved') {
        res.status(201).json({
          pendingApproval: true,
          approvalStatus: user.approval_status,
          message:
            'Account created! An administrator must approve your account before you can sign in.',
        });
        return;
      }

      const token = await createSession('user', user.id, rememberMe);

      res.status(201).json({
        token,
        pendingApproval: false,
        approvalStatus: 'approved',
        principal: {
          type: 'user',
          id: user.id,
          email: user.email,
          username: user.username,
          displayName: user.display_name,
          isAdmin: user.is_admin,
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

  // POST /api/auth/login (unified login for registered Users and shared read-only Guest accounts)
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

      const foundUser = await query<{
        id: string;
        email: string;
        username: string;
        display_name: string;
        password_hash: string;
        is_admin: boolean;
        approval_status: ApprovalStatus;
      }>(
        `SELECT id, email, username, display_name, password_hash, is_admin, approval_status
         FROM users
         WHERE LOWER(email) = $1 OR LOWER(username) = $1
         LIMIT 1`,
        [identifier]
      );

      const user = foundUser.rows[0];
      if (user) {
        const verifyResult = verifyPasswordWithStatus(password, user.password_hash);
        if (!verifyResult.valid) {
          authLimiter.record(key);
          res.status(401).json({ error: 'Invalid email/username or password.' });
          return;
        }

        if (user.approval_status === 'pending') {
          authLimiter.reset(key);
          res.status(403).json({
            error: 'Your account is pending administrator approval. Please check back once approved.',
            code: 'ACCOUNT_PENDING',
          });
          return;
        }

        if (user.approval_status === 'rejected') {
          authLimiter.reset(key);
          res.status(403).json({
            error: 'Your account request was declined by an administrator.',
            code: 'ACCOUNT_REJECTED',
          });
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
            isAdmin: user.is_admin,
          },
          families,
        });
        return;
      }

      // Fallback: check shared read-only guest_accounts by username
      const foundGuest = await query<{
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
        [identifier]
      );

      const guest = foundGuest.rows[0];
      const guestVerify =
        guest && guest.is_active
          ? verifyPasswordWithStatus(password, guest.password_hash)
          : { valid: false, needsRehash: false };

      if (!guest || !guest.is_active || !guestVerify.valid) {
        authLimiter.record(key);
        res.status(401).json({ error: 'Invalid email/username or password.' });
        return;
      }

      if (guestVerify.needsRehash) {
        await query(
          'UPDATE guest_accounts SET password_hash = $1, updated_at = NOW() WHERE id = $2',
          [hashPassword(password), guest.id]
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

      let pendingUsersCount = 0;
      if (principal.type === 'user' && principal.isAdmin) {
        const pendingRes = await query<{ count: number }>(
          `SELECT COUNT(*)::int AS count FROM users WHERE approval_status = 'pending'`
        );
        pendingUsersCount = pendingRes.rows[0]?.count ?? 0;
      }

      res.json({
        principal: toPublicPrincipal(principal),
        families,
        pendingUsersCount,
      });
    } catch (err) {
      console.error('[Auth] /me error:', err);
      res.status(500).json({ error: 'Failed to load profile.' });
    }
  });

  // PATCH /api/auth/profile
  app.patch('/api/auth/profile', requireUser, async (req: Request, res: Response) => {
    try {
      const user = req.authPrincipal as UserPrincipal;
      const hasDisplayName = req.body?.displayName !== undefined;
      const hasUsername = req.body?.username !== undefined;
      const hasEmail = req.body?.email !== undefined;

      if (!hasDisplayName && !hasUsername && !hasEmail) {
        res.status(400).json({ error: 'Provide at least one profile field to update.' });
        return;
      }

      const nextDisplayName = hasDisplayName
        ? typeof req.body.displayName === 'string'
          ? req.body.displayName.trim()
          : ''
        : user.displayName;
      const nextUsername = hasUsername
        ? typeof req.body.username === 'string'
          ? req.body.username.trim().toLowerCase()
          : ''
        : user.username;
      const nextEmail = hasEmail
        ? typeof req.body.email === 'string'
          ? req.body.email.trim().toLowerCase()
          : ''
        : user.email;

      if (!nextDisplayName || nextDisplayName.length > 64) {
        res.status(400).json({ error: 'Display name is required (max 64 characters).' });
        return;
      }
      if (!nextUsername || !USERNAME_REGEX.test(nextUsername)) {
        res.status(400).json({
          error: 'Username must be 2–32 characters using letters, numbers, dots, underscores, or hyphens.',
        });
        return;
      }
      if (!nextEmail || !EMAIL_REGEX.test(nextEmail) || nextEmail.length > 254) {
        res.status(400).json({ error: 'Please provide a valid email address.' });
        return;
      }

      if (nextUsername !== user.username.toLowerCase()) {
        const guestCollision = await query<{ id: string }>(
          'SELECT id FROM guest_accounts WHERE LOWER(username) = $1 LIMIT 1',
          [nextUsername]
        );
        if (guestCollision.rows.length > 0) {
          res.status(409).json({ error: 'That username is already taken.' });
          return;
        }
      }

      const updatedRes = await query<{
        id: string;
        email: string;
        username: string;
        display_name: string;
        is_admin: boolean;
      }>(
        `UPDATE users
         SET display_name = $1,
             username = $2,
             email = $3,
             updated_at = NOW()
         WHERE id = $4
         RETURNING id, email, username, display_name, is_admin`,
        [nextDisplayName, nextUsername, nextEmail, user.userId]
      );

      const updated = updatedRes.rows[0];
      if (!updated) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      res.json({
        principal: {
          type: 'user',
          id: updated.id,
          email: updated.email,
          username: updated.username,
          displayName: updated.display_name,
          isAdmin: updated.is_admin,
        },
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
      console.error('[Auth] Profile update error:', err);
      res.status(500).json({ error: 'Failed to update profile.' });
    }
  });

  // POST /api/auth/password
  app.post('/api/auth/password', requireUser, async (req: Request, res: Response) => {
    const key = getClientKey(req, 'change-password');
    const limit = authLimiter.check(key);
    if (!limit.allowed) {
      res.status(429).json({
        error: `Too many attempts. Please try again in ${limit.retryAfterSeconds}s.`,
      });
      return;
    }

    try {
      const user = req.authPrincipal as UserPrincipal;
      const currentPassword =
        typeof req.body?.currentPassword === 'string' ? req.body.currentPassword.trim() : '';
      const newPassword =
        typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : '';

      if (!currentPassword) {
        res.status(400).json({ error: 'Current password is required.' });
        return;
      }
      if (newPassword.length < 6 || newPassword.length > 128) {
        res.status(400).json({ error: 'New password must be between 6 and 128 characters.' });
        return;
      }

      const found = await query<{ password_hash: string }>(
        'SELECT password_hash FROM users WHERE id = $1',
        [user.userId]
      );
      const row = found.rows[0];
      const verifyResult = row
        ? verifyPasswordWithStatus(currentPassword, row.password_hash)
        : { valid: false, needsRehash: false };

      if (!verifyResult.valid) {
        authLimiter.record(key);
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }

      authLimiter.reset(key);
      const nextHash = hashPassword(newPassword);
      await withTransaction(async (client) => {
        await client.query(
          'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2',
          [nextHash, user.userId]
        );
        // Sign out other devices while keeping the current session active
        await client.query(
          'DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2',
          [user.userId, user.tokenHash]
        );
      });

      res.json({ ok: true });
    } catch (err) {
      console.error('[Auth] Change password error:', err);
      res.status(500).json({ error: 'Failed to update password.' });
    }
  });

  // DELETE /api/auth/account
  app.delete('/api/auth/account', requireUser, async (req: Request, res: Response) => {
    const key = getClientKey(req, 'delete-account');
    const limit = authLimiter.check(key);
    if (!limit.allowed) {
      res.status(429).json({
        error: `Too many attempts. Please try again in ${limit.retryAfterSeconds}s.`,
      });
      return;
    }

    try {
      const user = req.authPrincipal as UserPrincipal;
      const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
      if (!password) {
        res.status(400).json({ error: 'Current password is required to delete your account.' });
        return;
      }

      const found = await query<{ password_hash: string }>(
        'SELECT password_hash FROM users WHERE id = $1',
        [user.userId]
      );
      const row = found.rows[0];
      const verifyResult = row
        ? verifyPasswordWithStatus(password, row.password_hash)
        : { valid: false, needsRehash: false };

      if (!verifyResult.valid) {
        authLimiter.record(key);
        res.status(401).json({ error: 'Password is incorrect.' });
        return;
      }

      authLimiter.reset(key);
      const result = await deleteUserAccountWithData(user.userId, {
        allowLastAdminIfSoleUser: true,
      });

      if (!result.deleted) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      res.json({ ok: true, deletedCollections: result.deletedCollectionCount });
    } catch (err) {
      if (err instanceof Error && err.message === 'LAST_ADMIN') {
        res.status(400).json({
          error:
            'You are the last administrator while other approved accounts exist. Promote another admin before deleting your account.',
        });
        return;
      }
      console.error('[Auth] Delete account error:', err);
      res.status(500).json({ error: 'Failed to delete account.' });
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

/**
 * Permanently deletes a user account and all user-owned data (personal & owned collections,
 * local WebP uploads, guest accounts, invites, member statuses, and sessions).
 * For shared families and items added inside another owner's shared collection, transfers
 * ownership references safely so remaining family members do not lose their data.
 */
export async function deleteUserAccountWithData(
  userId: string,
  options: { allowLastAdminIfSoleUser?: boolean } = {}
): Promise<{ deleted: boolean; deletedCollectionCount: number }> {
  const { deleted, ownedCollectionIds } = await withTransaction(async (client) => {
    const existingRes = await client.query<{
      id: string;
      is_admin: boolean;
      approval_status: ApprovalStatus;
    }>('SELECT id, is_admin, approval_status FROM users WHERE id = $1 FOR UPDATE', [userId]);

    const existing = existingRes.rows[0];
    if (!existing) {
      return { deleted: false, ownedCollectionIds: [] as string[] };
    }

    if (existing.is_admin && existing.approval_status === 'approved') {
      const otherAdminsRes = await client.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM users
         WHERE is_admin = TRUE AND approval_status = 'approved' AND id <> $1`,
        [userId]
      );
      const otherApprovedUsersRes = await client.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM users
         WHERE approval_status = 'approved' AND id <> $1`,
        [userId]
      );
      const otherAdmins = otherAdminsRes.rows[0]?.count ?? 0;
      const otherApprovedUsers = otherApprovedUsersRes.rows[0]?.count ?? 0;

      if (otherAdmins === 0 && (otherApprovedUsers > 0 || !options.allowLastAdminIfSoleUser)) {
        throw new Error('LAST_ADMIN');
      }
    }

    const ownedColsRes = await client.query<{ id: string }>(
      'SELECT id FROM collections WHERE owner_user_id = $1',
      [userId]
    );
    const colIds = ownedColsRes.rows.map((r) => r.id);

    // Delete all collections owned by this user (cascades fields, labels, items, statuses, guest access)
    await client.query('DELETE FROM collections WHERE owner_user_id = $1', [userId]);

    // Reassign created_by on items this user added to another owner's shared collection
    await client.query(
      `UPDATE collection_items ci
       SET created_by = c.owner_user_id
       FROM collections c
       WHERE ci.collection_id = c.id AND ci.created_by = $1`,
      [userId]
    );

    // Remove user from all families first
    await client.query('DELETE FROM family_members WHERE user_id = $1', [userId]);

    // Transfer families.created_by to earliest remaining member, or delete empty families
    const createdFamiliesRes = await client.query<{ id: string }>(
      'SELECT id FROM families WHERE created_by = $1',
      [userId]
    );
    for (const fam of createdFamiliesRes.rows) {
      const nextMemberRes = await client.query<{ user_id: string }>(
        `SELECT user_id
         FROM family_members
         WHERE family_id = $1
         ORDER BY joined_at ASC
         LIMIT 1`,
        [fam.id]
      );
      const nextMember = nextMemberRes.rows[0];
      if (nextMember) {
        await client.query('UPDATE families SET created_by = $1 WHERE id = $2', [
          nextMember.user_id,
          fam.id,
        ]);
      } else {
        await client.query('DELETE FROM families WHERE id = $1', [fam.id]);
      }
    }

    // Finally delete the user (cascades sessions, guest_accounts, family_invites, item_member_statuses)
    await client.query('DELETE FROM users WHERE id = $1', [userId]);

    return { deleted: true, ownedCollectionIds: colIds };
  });

  if (deleted && ownedCollectionIds.length > 0) {
    await Promise.allSettled(ownedCollectionIds.map((colId) => deleteCollectionUploads(colId)));
  }

  return { deleted, deletedCollectionCount: ownedCollectionIds.length };
}
