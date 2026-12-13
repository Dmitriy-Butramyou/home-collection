import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Express, Request, Response, NextFunction } from 'express';
import { getFirestoreDb, doc, getDoc, setDoc } from '../lib/firebaseServer';
import { createAsyncJsonWriter } from '../lib/asyncFileStore';
import {
  hashPin,
  verifyPin,
  verifyPinWithStatus,
  generateRandomPin,
  createRateLimiter,
} from '../lib/security';

export interface AllowedUser {
  id: string;
  name: string;
  pinHash: string;
  role: 'admin' | 'member';
  createdAt: string;
}

export interface SessionUser {
  id: string;
  name: string;
  role: 'admin' | 'member' | 'guest';
}

export interface AuthSession {
  userId: string;
  role?: 'admin' | 'member' | 'guest';
  expiresAt: number;
}

export interface AuthData {
  allowedUsers: AllowedUser[];
  familyPasscodeHash: string;
  guestPinHash: string;
  sessions: Record<string, AuthSession>;
}

export interface AuthenticatedRequest extends Request {
  user?: SessionUser;
  token?: string;
}

const DATA_DIR = path.join(process.cwd(), 'data');
const DATA_AUTH_FILE = path.join(DATA_DIR, 'auth.json');
const authWriter = createAsyncJsonWriter(DATA_AUTH_FILE, { mode: 0o600 });
const MAX_SESSIONS_PER_USER = 20;

export const authFailureLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, maxAttempts: 5 });
export const lookupRateLimiter = createRateLimiter({ windowMs: 60 * 1000, maxAttempts: 30 });
export const mediaJitRateLimiter = createRateLimiter({ windowMs: 60 * 1000, maxAttempts: 60 });

let authCache: AuthData = {
  allowedUsers: [],
  familyPasscodeHash: '',
  guestPinHash: '',
  sessions: {},
};

export function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function getBootstrapPin(envKey: string, label: string): string {
  const fromEnv = process.env[envKey]?.trim();
  if (fromEnv && fromEnv.length >= 4) {
    return fromEnv;
  }
  const generated = generateRandomPin(6);
  console.warn(
    `[Auth] No existing ${label} PIN found and ${envKey} is unset. Generated one-time bootstrap PIN: ${generated} (change immediately after sign-in).`
  );
  return generated;
}

function createInitialAuthData(): AuthData {
  return {
    allowedUsers: [
      {
        id: 'dima',
        name: 'Dima',
        pinHash: hashPin(getBootstrapPin('INITIAL_DIMA_PIN', 'Dima')),
        role: 'admin',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'masha',
        name: 'Masha',
        pinHash: hashPin(getBootstrapPin('INITIAL_MASHA_PIN', 'Masha')),
        role: 'admin',
        createdAt: new Date().toISOString(),
      },
    ],
    familyPasscodeHash: '',
    guestPinHash: hashPin(getBootstrapPin('INITIAL_GUEST_PIN', 'Guest')),
    sessions: {},
  };
}

function isHashedPin(value: unknown): value is string {
  return typeof value === 'string' && (value.startsWith('pbkdf2_v2:') || value.startsWith('pbkdf2:'));
}

function sanitizeUser(user: any): AllowedUser {
  const pin = typeof user?.pin === 'string' ? user.pin.trim() : '';
  let pinHash: string;
  if (isHashedPin(user?.pinHash)) {
    pinHash = user.pinHash;
  } else if (typeof user?.pinHash === 'string' && user.pinHash.trim()) {
    pinHash = hashPin(user.pinHash);
  } else if (pin) {
    pinHash = hashPin(pin);
  } else {
    pinHash = hashPin(generateRandomPin(8));
  }

  return {
    id: String(user?.id || '').trim(),
    name: String(user?.name || '').trim(),
    pinHash,
    role: user?.role === 'admin' ? 'admin' : 'member',
    createdAt: user?.createdAt || new Date().toISOString(),
  };
}

export function pruneExpiredSessions(sessions: AuthData['sessions']): boolean {
  const now = Date.now();
  let changed = false;

  for (const [token, sess] of Object.entries(sessions)) {
    if (!sess || typeof sess.expiresAt !== 'number' || now > sess.expiresAt) {
      delete sessions[token];
      changed = true;
    }
  }

  // Cap active sessions per user to prevent unbounded growth in auth.json & Firestore
  const byUser = new Map<string, Array<[string, number]>>();
  for (const [token, sess] of Object.entries(sessions)) {
    const uid = sess.userId || 'unknown';
    const list = byUser.get(uid) || [];
    list.push([token, sess.expiresAt]);
    byUser.set(uid, list);
  }

  for (const entries of byUser.values()) {
    if (entries.length > MAX_SESSIONS_PER_USER) {
      entries.sort((a, b) => b[1] - a[1]); // Keep newest expirations
      for (const [staleToken] of entries.slice(MAX_SESSIONS_PER_USER)) {
        delete sessions[staleToken];
        changed = true;
      }
    }
  }

  return changed;
}

export function loadAuthData(): AuthData {
  try {
    if (fs.existsSync(DATA_AUTH_FILE)) {
      const raw = fs.readFileSync(DATA_AUTH_FILE, 'utf8');
      const parsed = JSON.parse(raw);

      const rawUsers: unknown[] = Array.isArray(parsed.allowedUsers) ? parsed.allowedUsers : [];
      authCache.allowedUsers = rawUsers.map(sanitizeUser).filter((u) => Boolean(u.id && u.name));
      authCache.familyPasscodeHash = isHashedPin(parsed.familyPasscodeHash) ? parsed.familyPasscodeHash : '';

      if (isHashedPin(parsed.guestPinHash)) {
        authCache.guestPinHash = parsed.guestPinHash;
      } else {
        authCache.guestPinHash = hashPin(getBootstrapPin('INITIAL_GUEST_PIN', 'Guest'));
      }

      authCache.sessions = parsed.sessions && typeof parsed.sessions === 'object' ? parsed.sessions : {};
      pruneExpiredSessions(authCache.sessions);

      // Ensure Dima and Masha are present
      if (!authCache.allowedUsers.some((u) => u.id === 'dima')) {
        authCache.allowedUsers.unshift({
          id: 'dima',
          name: 'Dima',
          pinHash: hashPin(getBootstrapPin('INITIAL_DIMA_PIN', 'Dima')),
          role: 'admin',
          createdAt: new Date().toISOString(),
        });
      }
      if (!authCache.allowedUsers.some((u) => u.id === 'masha')) {
        authCache.allowedUsers.push({
          id: 'masha',
          name: 'Masha',
          pinHash: hashPin(getBootstrapPin('INITIAL_MASHA_PIN', 'Masha')),
          role: 'admin',
          createdAt: new Date().toISOString(),
        });
      }
      return authCache;
    }
  } catch (err) {
    console.error('Error reading auth.json, initializing default:', err);
  }

  authCache = createInitialAuthData();
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DATA_AUTH_FILE, JSON.stringify(authCache, null, 2), { mode: 0o600 });
  return authCache;
}

export async function syncAuthWithFirestore(): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;

  try {
    const authSettingsRef = doc(db, 'settings', 'auth');
    const authSnap = await getDoc(authSettingsRef);

    if (authSnap.exists()) {
      const remoteData = authSnap.data() as Record<string, any>;
      if (remoteData.allowedUsers && Array.isArray(remoteData.allowedUsers) && remoteData.allowedUsers.length > 0) {
        authCache.allowedUsers = remoteData.allowedUsers
          .map(sanitizeUser)
          .filter((u: AllowedUser) => Boolean(u.id && u.name));
      }
      if (isHashedPin(remoteData.guestPinHash)) {
        authCache.guestPinHash = remoteData.guestPinHash;
      }
      if (remoteData.sessions && typeof remoteData.sessions === 'object') {
        authCache.sessions = { ...authCache.sessions, ...remoteData.sessions };
      }
      const pruned = pruneExpiredSessions(authCache.sessions);

      authWriter.schedule(authCache);
      if (pruned) {
        saveAuthData();
      }
      console.log('[Firestore] Synced auth & allowed users from Cloud Firestore with encrypted PINs.');
    } else {
      await setDoc(authSettingsRef, {
        allowedUsers: authCache.allowedUsers,
        guestPinHash: authCache.guestPinHash,
        sessions: authCache.sessions,
        updatedAt: new Date().toISOString(),
      });
      console.log('[Firestore] Seeded initial encrypted auth to Cloud Firestore.');
    }
  } catch (err) {
    console.error('[Firestore] Failed syncing auth with Firestore:', err);
  }
}

export function saveAuthData(): void {
  pruneExpiredSessions(authCache.sessions);
  authWriter.schedule(authCache);

  const db = getFirestoreDb();
  if (db) {
    const authSettingsRef = doc(db, 'settings', 'auth');
    setDoc(authSettingsRef, {
      allowedUsers: authCache.allowedUsers,
      guestPinHash: authCache.guestPinHash,
      sessions: authCache.sessions,
      updatedAt: new Date().toISOString(),
    }).catch((err) => {
      console.error('[Firestore] Error saving auth to cloud:', err);
    });
  }
}

export function startSessionPruneTimer(): void {
  setInterval(() => {
    if (pruneExpiredSessions(authCache.sessions)) {
      saveAuthData();
    }
  }, 60 * 60 * 1000).unref();
}

// ================= AUTH MIDDLEWARE =================

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required. This library is private.' });
  }

  const token = authHeader.split(' ')[1];
  const session = authCache.sessions[token];
  if (!session) {
    return res.status(401).json({ error: 'Invalid or expired session. Please log in.' });
  }

  if (Date.now() > session.expiresAt) {
    delete authCache.sessions[token];
    saveAuthData();
    return res.status(401).json({ error: 'Session expired. Please log in again.' });
  }

  // Handle Guest session
  if (session.userId === 'guest' || session.role === 'guest') {
    req.user = { id: 'guest', name: 'Guest', role: 'guest' };
    req.token = token;

    if (req.method !== 'GET' && req.path !== '/api/auth/logout') {
      return res.status(403).json({ error: 'Forbidden: Guests have read-only access.' });
    }

    if (req.path.includes('export') || req.path.includes('export-csv')) {
      return res.status(403).json({ error: 'Forbidden: Export CSV is restricted to library owners.' });
    }

    return next();
  }

  const user = authCache.allowedUsers.find((u) => u.id === session.userId);
  if (!user) {
    return res.status(401).json({ error: 'User is not authorized for this library.' });
  }

  req.user = { id: user.id, name: user.name, role: user.role };
  req.token = token;
  next();
}

export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden: This action is restricted to library owners.' });
  }
  next();
}

export function enforceLookupRateLimit(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (req.user?.role === 'guest') {
    return res.status(403).json({ error: 'Forbidden: Metadata lookup is restricted to library owners and members.' });
  }
  const ip = getClientIp(req);
  const limit = lookupRateLimiter.record(`lookup:${ip}`);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSeconds));
    return res.status(429).json({ error: 'Too many metadata lookup requests. Please wait a moment.' });
  }
  next();
}

// ================= AUTH ROUTES =================

export function registerAuthRoutes(app: Express): void {
  // Check session status (only exposes allowedProfiles to authenticated non-guest users)
  app.get('/api/auth/status', (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.json({ authenticated: false });
    }

    const token = authHeader.split(' ')[1];
    const session = authCache.sessions[token];
    if (!session || Date.now() > session.expiresAt) {
      return res.json({ authenticated: false });
    }

    if (session.userId === 'guest' || session.role === 'guest') {
      return res.json({
        authenticated: true,
        user: { id: 'guest', name: 'Guest', role: 'guest' },
      });
    }

    const user = authCache.allowedUsers.find((u) => u.id === session.userId);
    if (!user) {
      return res.json({ authenticated: false });
    }

    const allowedProfiles =
      user.role === 'admin'
        ? authCache.allowedUsers.map((u) => ({ id: u.id, name: u.name, role: u.role }))
        : [{ id: user.id, name: user.name, role: user.role }];

    res.json({
      authenticated: true,
      user: { id: user.id, name: user.name, role: user.role },
      allowedProfiles,
    });
  });

  // Guest PIN login endpoint (rate-limited)
  app.post('/api/auth/guest-login', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const limit = authFailureLimiter.check(`guest:${ip}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      return res.status(429).json({
        error: `Too many failed login attempts. Try again in ${Math.ceil(limit.retryAfterSeconds / 60)} minute(s).`,
      });
    }

    const { pin } = req.body || {};
    if (!pin || typeof pin !== 'string') {
      return res.status(400).json({ error: 'PIN is required.' });
    }

    if (!authCache.guestPinHash) {
      return res.status(503).json({ error: 'Guest access is not configured.' });
    }

    const verification = verifyPinWithStatus(pin.trim(), authCache.guestPinHash);
    if (!verification.valid) {
      authFailureLimiter.record(`guest:${ip}`);
      return res.status(401).json({ error: 'Incorrect Guest PIN. Access denied.' });
    }

    authFailureLimiter.reset(`guest:${ip}`);
    if (verification.needsRehash) {
      authCache.guestPinHash = hashPin(pin.trim());
    }

    const token = crypto.randomBytes(32).toString('hex');
    authCache.sessions[token] = {
      userId: 'guest',
      role: 'guest',
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    };
    saveAuthData();

    res.json({
      success: true,
      token,
      user: { id: 'guest', name: 'Guest', role: 'guest' },
    });
  });

  // Owner Login endpoint (requires both username and password/PIN; rate-limited)
  app.post(['/api/auth/owner-login', '/api/auth/login'], (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const limit = authFailureLimiter.check(`owner:${ip}`);
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      return res.status(429).json({
        error: `Too many failed login attempts. Try again in ${Math.ceil(limit.retryAfterSeconds / 60)} minute(s).`,
      });
    }

    const { username, password, userId, pin, rememberMe } = req.body || {};
    const inputIdentifier =
      typeof (username ?? userId) === 'string' ? String(username ?? userId).trim().toLowerCase() : '';
    const inputSecret =
      typeof (password ?? pin) === 'string' ? String(password ?? pin).trim() : '';

    if (!inputIdentifier || !inputSecret) {
      return res.status(400).json({ error: 'Username and password/PIN are required.' });
    }

    let matchedUser: AllowedUser | undefined;
    let needsRehash = false;

    const user = authCache.allowedUsers.find(
      (u) => u.id.toLowerCase() === inputIdentifier || u.name.toLowerCase() === inputIdentifier
    );
    if (user) {
      const verification = verifyPinWithStatus(inputSecret, user.pinHash);
      if (verification.valid) {
        matchedUser = user;
        needsRehash = verification.needsRehash;
      }
    }

    if (!matchedUser) {
      authFailureLimiter.record(`owner:${ip}`);
      return res.status(401).json({ error: 'Invalid username or password. Access denied.' });
    }

    authFailureLimiter.reset(`owner:${ip}`);
    if (needsRehash) {
      matchedUser.pinHash = hashPin(inputSecret);
    }

    const token = crypto.randomBytes(32).toString('hex');
    const validDurationMs = rememberMe ? 90 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
    authCache.sessions[token] = {
      userId: matchedUser.id,
      role: matchedUser.role,
      expiresAt: Date.now() + validDurationMs,
    };
    saveAuthData();

    res.json({
      success: true,
      token,
      user: {
        id: matchedUser.id,
        name: matchedUser.name,
        role: matchedUser.role,
      },
    });
  });

  // Update Guest PIN (Owner only)
  app.post(['/api/settings/guest-pin', '/api/auth/update-guest-pin'], requireAuth, requireAdmin, (req: Request, res: Response) => {
    const { newPin } = req.body || {};
    if (!newPin || typeof newPin !== 'string' || newPin.trim().length < 4 || newPin.trim().length > 64) {
      return res.status(400).json({ error: 'Guest PIN must be between 4 and 64 characters.' });
    }

    authCache.guestPinHash = hashPin(newPin.trim());
    for (const [token, sess] of Object.entries(authCache.sessions)) {
      if (sess.userId === 'guest' || sess.role === 'guest') {
        delete authCache.sessions[token];
      }
    }
    saveAuthData();

    res.json({ success: true, message: 'Guest PIN updated successfully.' });
  });

  // Get Guest PIN configuration info (Owner only)
  app.get(['/api/settings/guest-pin', '/api/auth/guest-pin-info'], requireAuth, requireAdmin, (_req: Request, res: Response) => {
    res.json({
      configured: Boolean(authCache.guestPinHash),
      defaultPinIsActive: Boolean(authCache.guestPinHash) && verifyPin('1111', authCache.guestPinHash),
    });
  });

  // Logout endpoint
  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      delete authCache.sessions[token];
      saveAuthData();
    }
    res.json({ success: true, message: 'Logged out successfully.' });
  });

  // Revoke all other active sessions (Owner only)
  app.post('/api/auth/revoke-all-sessions', requireAuth, requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const currentToken = req.token;
    let revokedCount = 0;
    for (const token of Object.keys(authCache.sessions)) {
      if (token !== currentToken) {
        delete authCache.sessions[token];
        revokedCount++;
      }
    }
    saveAuthData();
    res.json({ success: true, revokedCount, message: `Revoked ${revokedCount} other session(s).` });
  });

  // Allowed users management (blocks guests; returns full list only to admins)
  app.get('/api/auth/allowed-users', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const currentUser = req.user!;
    if (currentUser.role === 'guest') {
      return res.status(403).json({ error: 'Forbidden: Guests cannot view user accounts.' });
    }

    const visibleUsers =
      currentUser.role === 'admin'
        ? authCache.allowedUsers
        : authCache.allowedUsers.filter((u) => u.id === currentUser.id);

    const users = visibleUsers.map((u) => ({
      id: u.id,
      name: u.name,
      role: u.role,
      createdAt: u.createdAt,
      hasPin: Boolean(u.pinHash),
    }));
    res.json({ users });
  });

  // Update PIN (non-admins can ONLY change their own PIN with valid oldPin)
  app.post('/api/auth/update-pin', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const currentUser = req.user!;
    const currentToken = req.token;
    const { targetUserId, oldPin, newPin } = req.body || {};

    if (!newPin || typeof newPin !== 'string' || newPin.trim().length < 4 || newPin.trim().length > 128) {
      return res.status(400).json({ error: 'PIN/Passcode must be between 4 and 128 characters.' });
    }

    const targetId = typeof targetUserId === 'string' && targetUserId.trim() ? targetUserId.trim() : currentUser.id;

    if (currentUser.role !== 'admin' && targetId !== currentUser.id) {
      return res.status(403).json({ error: 'Forbidden: You can only change your own PIN.' });
    }

    const targetUser = authCache.allowedUsers.find((u) => u.id === targetId);
    if (!targetUser) {
      return res.status(404).json({ error: 'User not found.' });
    }

    if (currentUser.role !== 'admin') {
      if (!oldPin || typeof oldPin !== 'string' || !verifyPin(oldPin, targetUser.pinHash)) {
        return res.status(401).json({ error: 'Existing PIN is incorrect.' });
      }
    }

    targetUser.pinHash = hashPin(newPin.trim());

    for (const [token, sess] of Object.entries(authCache.sessions)) {
      if (sess.userId === targetId && token !== currentToken) {
        delete authCache.sessions[token];
      }
    }

    saveAuthData();
    res.json({ success: true, message: `PIN updated for ${targetUser.name}.` });
  });

  // Add newly allowed person (admin only)
  app.post('/api/auth/add-user', requireAuth, requireAdmin, (req: Request, res: Response) => {
    const { name, pin, role } = req.body || {};
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      typeof pin !== 'string' ||
      pin.trim().length < 4 ||
      pin.trim().length > 128
    ) {
      return res.status(400).json({ error: 'Name and an initial PIN (at least 4 characters) are required.' });
    }

    const id = name.trim().toLowerCase().replace(/[^a-z0-9]/g, '') || 'user_' + Date.now();
    if (authCache.allowedUsers.some((u) => u.id === id)) {
      return res.status(400).json({ error: 'A user with this name already exists.' });
    }

    const newUser: AllowedUser = {
      id,
      name: name.trim(),
      pinHash: hashPin(pin.trim()),
      role: role === 'admin' ? 'admin' : 'member',
      createdAt: new Date().toISOString(),
    };

    authCache.allowedUsers.push(newUser);
    saveAuthData();

    res.status(201).json({
      success: true,
      user: {
        id: newUser.id,
        name: newUser.name,
        role: newUser.role,
      },
    });
  });

  // Remove allowed person (admin only)
  app.delete('/api/auth/remove-user/:id', requireAuth, requireAdmin, (req: Request, res: Response) => {
    const targetId = req.params.id;
    if (targetId === 'dima' || targetId === 'masha') {
      return res.status(400).json({ error: 'Cannot remove primary library owners (Dima and Masha).' });
    }

    authCache.allowedUsers = authCache.allowedUsers.filter((u) => u.id !== targetId);
    for (const [token, sess] of Object.entries(authCache.sessions)) {
      if (sess.userId === targetId) {
        delete authCache.sessions[token];
      }
    }
    saveAuthData();

    res.json({ success: true, message: 'User removed from allowed list.' });
  });
}
