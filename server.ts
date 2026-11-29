import express, { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { createServer as createViteServer } from 'vite';
import {
  getFirestoreDb,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  collection,
  getDocs,
  writeBatch,
} from './src/lib/firebaseServer';
import {
  syncVinylsWithFirestore,
  getAllVinyls,
  getVinylById,
  addVinyl,
  updateVinyl,
  deleteVinyl,
  findAlbumCover,
  exportVinylsCsv,
} from './src/lib/vinylServer';
import {
  syncGamesWithFirestore,
  getAllGames,
  getGameById,
  addGame,
  updateGame,
  deleteGame,
  lookupBoardGameCoverAndInfo,
  exportGamesCsv,
} from './src/lib/gameServer';
import {
  queueLocalization,
  getOrGenerateLocalMedia,
  initializeMediaStorage,
  getQueueStatus,
  MediaCollectionName,
} from './src/lib/mediaOptimizationService';

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '15mb' }));

// Ensure public/media subdirectories exist on startup
initializeMediaStorage();

app.get('/favicon.ico', (_req: Request, res: Response) => {
  res.sendFile(path.join(process.cwd(), 'public', 'favicon.svg'), {
    headers: { 'Content-Type': 'image/svg+xml' },
  });
});

const DATA_DIR = path.join(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'library.json');
const DATA_AUTH_FILE = path.join(DATA_DIR, 'auth.json');

interface Book {
  id: string;
  title: string;
  author: string;
  language: string;
  genre: string;
  coverUrl?: string;
  externalCoverUrl?: string | null;
  localCoverPath?: string | null;
  localizationFailed?: boolean;
  description?: string;
  dimaStatus: 'Not Read' | 'Reading Now' | 'Finished';
  mashaStatus: 'Not Read' | 'Reading Now' | 'Finished';
  dimaDateFinished?: string;
  mashaDateFinished?: string;
  isbn?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

interface AllowedUser {
  id: string;
  name: string;
  pinHash: string;
  role: 'admin' | 'member';
  createdAt: string;
}

interface AuthData {
  allowedUsers: AllowedUser[];
  familyPasscodeHash: string;
  guestPinHash: string;
  sessions: Record<string, { userId: string; role?: 'admin' | 'member' | 'guest'; expiresAt: number }>;
}

// Secure password / PIN hashing utilities (PBKDF2 with unique salt)
function hashPin(pin: string, salt?: string): string {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.pbkdf2Sync(pin.trim(), actualSalt, 10000, 64, 'sha512').toString('hex');
  return `pbkdf2:${actualSalt}:${derivedKey}`;
}

function verifyPin(pin: string, storedHash: string): boolean {
  if (!storedHash) return false;
  if (!storedHash.startsWith('pbkdf2:')) {
    // Gracefully check legacy plain-text PIN and auto-upgrade
    return pin.trim() === storedHash.trim();
  }
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, originalKey] = parts;
  const derivedKey = crypto.pbkdf2Sync(pin.trim(), salt, 10000, 64, 'sha512').toString('hex');
  return crypto.timingSafeEqual(Buffer.from(derivedKey, 'hex'), Buffer.from(originalKey, 'hex'));
}

// In-memory cache synced to disk
let booksCache: Book[] = [];
let authCache: AuthData = {
  allowedUsers: [
    {
      id: 'dima',
      name: 'Dima',
      pinHash: hashPin('9513'),
      role: 'admin',
      createdAt: new Date().toISOString(),
    },
    {
      id: 'masha',
      name: 'Masha',
      pinHash: hashPin('2025'),
      role: 'admin',
      createdAt: new Date().toISOString(),
    },
  ],
  familyPasscodeHash: hashPin('library123'),
  guestPinHash: hashPin('1111'),
  sessions: {},
};

function sanitizeUser(user: any): AllowedUser {
  const pin = user.pin || '';
  const pinHash = user.pinHash
    ? (user.pinHash.startsWith('pbkdf2:') ? user.pinHash : hashPin(user.pinHash))
    : (pin ? hashPin(pin) : hashPin('1234'));

  return {
    id: user.id,
    name: user.name,
    pinHash,
    role: user.role === 'admin' ? 'admin' : 'member',
    createdAt: user.createdAt || new Date().toISOString(),
  };
}

function loadAuthData(): AuthData {
  try {
    if (fs.existsSync(DATA_AUTH_FILE)) {
      const raw = fs.readFileSync(DATA_AUTH_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      
      let rawUsers: any[] = parsed.allowedUsers || [];
      authCache.allowedUsers = rawUsers.map(sanitizeUser);
      
      if (parsed.familyPasscodeHash) {
        authCache.familyPasscodeHash = parsed.familyPasscodeHash;
      } else if (parsed.familyPasscode) {
        authCache.familyPasscodeHash = hashPin(parsed.familyPasscode);
      } else {
        authCache.familyPasscodeHash = hashPin('library123');
      }

      if (parsed.guestPinHash) {
        authCache.guestPinHash = parsed.guestPinHash;
      } else {
        authCache.guestPinHash = hashPin('1111');
      }
      authCache.sessions = parsed.sessions || {};

      // Ensure Dima and Masha are present
      if (!authCache.allowedUsers.some((u) => u.id === 'dima')) {
        authCache.allowedUsers.unshift({
          id: 'dima',
          name: 'Dima',
          pinHash: hashPin('9513'),
          role: 'admin',
          createdAt: new Date().toISOString(),
        });
      }
      if (!authCache.allowedUsers.some((u) => u.id === 'masha')) {
        authCache.allowedUsers.push({
          id: 'masha',
          name: 'Masha',
          pinHash: hashPin('2025'),
          role: 'admin',
          createdAt: new Date().toISOString(),
        });
      }
      return authCache;
    }
  } catch (err) {
    console.error('Error reading auth.json, initializing default:', err);
  }

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DATA_AUTH_FILE, JSON.stringify(authCache, null, 2));
  return authCache;
}

async function syncAuthWithFirestore(): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;

  try {
    const authSettingsRef = doc(db, 'settings', 'auth');
    const authSnap = await getDoc(authSettingsRef);

    if (authSnap.exists()) {
      const remoteData = authSnap.data() as any;
      if (remoteData.allowedUsers && Array.isArray(remoteData.allowedUsers) && remoteData.allowedUsers.length > 0) {
        authCache.allowedUsers = remoteData.allowedUsers.map(sanitizeUser);
      }
      if (remoteData.familyPasscodeHash) {
        authCache.familyPasscodeHash = remoteData.familyPasscodeHash;
      } else if (remoteData.familyPasscode) {
        authCache.familyPasscodeHash = hashPin(remoteData.familyPasscode);
      }
      if (remoteData.guestPinHash) {
        authCache.guestPinHash = remoteData.guestPinHash;
      }
      if (remoteData.sessions) {
        authCache.sessions = { ...authCache.sessions, ...remoteData.sessions };
      }
      // Save local clean backup
      try {
        if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(DATA_AUTH_FILE, JSON.stringify(authCache, null, 2));
      } catch {}
      console.log('[Firestore] Synced auth & allowed users from Cloud Firestore with encrypted PINs.');
    } else {
      // First boot: Seed current auth settings to Cloud Firestore
      await setDoc(authSettingsRef, {
        allowedUsers: authCache.allowedUsers,
        familyPasscodeHash: authCache.familyPasscodeHash,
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

function saveAuthData(): void {
  // 1. Save local backup immediately with encrypted PINs
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(DATA_AUTH_FILE, JSON.stringify(authCache, null, 2));
  } catch (err) {
    console.error('Failed to persist auth.json:', err);
  }

  // 2. Persist to Cloud Firestore asynchronously
  const db = getFirestoreDb();
  if (db) {
    const authSettingsRef = doc(db, 'settings', 'auth');
    setDoc(authSettingsRef, {
      allowedUsers: authCache.allowedUsers,
      familyPasscodeHash: authCache.familyPasscodeHash,
      guestPinHash: authCache.guestPinHash,
      sessions: authCache.sessions,
      updatedAt: new Date().toISOString(),
    }).catch((err) => {
      console.error('[Firestore] Error saving auth to cloud:', err);
    });
  }
}

// ================= DTO SECURITY SANITIZERS (GUEST MODE) =================
// When user is authenticated as Guest, strip reading statuses and vinyl prices
function sanitizeBookForRole(book: Book, role?: string): Partial<Book> {
  if (role === 'guest') {
    const copy: any = { ...book };
    delete copy.dimaStatus;
    delete copy.mashaStatus;
    delete copy.dimaDateFinished;
    delete copy.mashaDateFinished;
    delete copy.dateFinishedDima;
    delete copy.dateFinishedMasha;
    return copy;
  }
  return book;
}

function sanitizeVinylForRole(vinyl: any, role?: string): any {
  if (role === 'guest') {
    const copy: any = { ...vinyl };
    delete copy.price;
    return copy;
  }
  return vinyl;
}

// Load auth on boot
loadAuthData();

function normalizeBook(b: any): Book {
  return {
    ...b,
    externalCoverUrl: b.externalCoverUrl !== undefined ? b.externalCoverUrl : (b.coverUrl || null),
    localCoverPath: b.localCoverPath !== undefined ? b.localCoverPath : null,
    localizationFailed: b.localizationFailed !== undefined ? b.localizationFailed : false,
  };
}

function loadBooks(): Book[] {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      booksCache = Array.isArray(parsed) ? parsed.map(normalizeBook) : [];
      return booksCache;
    }
  } catch (err) {
    console.error('Error reading library.json:', err);
  }

  booksCache = [];
  return booksCache;
}

async function syncBooksWithFirestore(): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;

  try {
    const booksCol = collection(db, 'books');
    const snapshot = await getDocs(booksCol);

    if (!snapshot.empty) {
      const remoteBooks: Book[] = [];
      snapshot.forEach((docSnap) => {
        remoteBooks.push(normalizeBook(docSnap.data()));
      });
      // Sort books descending by updatedAt or createdAt
      remoteBooks.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      booksCache = remoteBooks;

      // Save local backup file
      try {
        if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(DATA_FILE, JSON.stringify(booksCache, null, 2));
      } catch {}
      console.log(`[Firestore] Successfully loaded ${booksCache.length} books directly from Cloud Firestore.`);
    } else {
      console.log('[Firestore] Database collection "books" is ready.');
    }
  } catch (err) {
    console.error('[Firestore] Error syncing books with Cloud Firestore:', err);
  }
}

function saveBooks(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(DATA_FILE, JSON.stringify(booksCache, null, 2));
  } catch (err) {
    console.error('Failed to persist library.json:', err);
  }
}

function cleanBookForFirestore(book: Book): Record<string, any> {
  const cleaned: Record<string, any> = {};
  for (const [key, value] of Object.entries(book)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

// Helper to save a single book to Firestore cloud database
async function persistBookToFirestore(book: Book): Promise<void> {
  const db = getFirestoreDb();
  if (!db) {
    console.warn(`[Firestore] Cannot persist book ${book.id}: database not initialized.`);
    return;
  }
  try {
    const bookRef = doc(db, 'books', book.id);
    const cleaned = cleanBookForFirestore(book);
    await setDoc(bookRef, cleaned);
    console.log(`[Firestore] Successfully persisted book "${book.title}" (${book.id}) to cloud Firestore.`);
  } catch (err) {
    console.error(`[Firestore] Failed saving book ${book.id} to cloud:`, err);
    throw err;
  }
}

// Helper to delete a book from Firestore cloud database
async function deleteBookFromFirestore(bookId: string): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;
  try {
    const bookRef = doc(db, 'books', bookId);
    await deleteDoc(bookRef);
  } catch (err) {
    console.error(`[Firestore] Failed deleting book ${bookId} from cloud:`, err);
  }
}

// Helper to update a book document in cache and Firestore
async function updateBookDocument(
  bookId: string,
  updatedFields: Partial<Book>
): Promise<void> {
  const index = booksCache.findIndex((b) => b.id === bookId);
  if (index !== -1) {
    booksCache[index] = {
      ...booksCache[index],
      ...updatedFields,
      updatedAt: new Date().toISOString(),
    };
    saveBooks();
    await persistBookToFirestore(booksCache[index]).catch((err) => {
      console.warn(`[MediaService] Book persist warning for ${bookId}:`, err);
    });
  }
}

// Helper to trigger media localization if requester is Owner (Section 5: Owner only)
function triggerLocalizationIfOwner(
  role: string | undefined,
  collectionName: MediaCollectionName,
  item: any
): void {
  if (role !== 'admin') return; // Guests never trigger localization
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

// Background batch queue helper for Owners (staggers queueing to avoid burst)
function batchTriggerLocalizationIfOwner(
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

// Initialize books on startup
loadBooks();
console.log(`Loaded ${booksCache.length} books in local cache. Connecting to Firestore...`);

async function warmMissingMedia(collectionName: MediaCollectionName) {
  try {
    let items: any[] = [];
    if (collectionName === 'books') items = booksCache;
    else if (collectionName === 'vinyls') items = await getAllVinyls();
    else if (collectionName === 'games') items = await getAllGames();

    for (const item of items) {
      const sourceUrl = item.externalCoverUrl || item.coverUrl;
      if (!sourceUrl) continue;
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

// Asynchronously sync cloud data and warm local media cache
syncAuthWithFirestore().catch(console.error);
syncBooksWithFirestore().then(() => warmMissingMedia('books')).catch(console.error);
syncVinylsWithFirestore().then(() => warmMissingMedia('vinyls')).catch(console.error);
syncGamesWithFirestore().then(() => warmMissingMedia('games')).catch(console.error);

function getTodayString(): string {
  const d = new Date();
  return d.toISOString().split('T')[0];
}

// ================= AUTH MIDDLEWARE & ROUTES =================

function requireAuth(req: Request, res: Response, next: () => void) {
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
    (req as any).user = {
      id: 'guest',
      name: 'Guest',
      role: 'guest',
    };
    (req as any).token = token;

    // Feature Specification: Request Blocking (DTO Security)
    // "Any request other than GET (e.g., POST, PUT, DELETE) from a Guest session must be rejected with a 403 Forbidden error."
    // Exception: Allow logout POST /api/auth/logout
    if (req.method !== 'GET' && req.path !== '/api/auth/logout') {
      return res.status(403).json({ error: 'Forbidden: Guests have read-only access.' });
    }

    // Feature Specification: Hide Export CSV
    if (req.path.includes('export') || req.path.includes('export-csv')) {
      return res.status(403).json({ error: 'Forbidden: Export CSV is restricted to library owners.' });
    }

    return next();
  }

  const user = authCache.allowedUsers.find((u) => u.id === session.userId);
  if (!user) {
    return res.status(401).json({ error: 'User is not authorized for this library.' });
  }

  (req as any).user = user;
  (req as any).token = token;
  next();
}

// Check session status & get allowed public profiles
app.get('/api/auth/status', (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  const allowedProfiles = authCache.allowedUsers.map((u) => ({
    id: u.id,
    name: u.name,
    role: u.role,
  }));

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.json({ authenticated: false, allowedProfiles });
  }

  const token = authHeader.split(' ')[1];
  const session = authCache.sessions[token];
  if (!session || Date.now() > session.expiresAt) {
    return res.json({ authenticated: false, allowedProfiles });
  }

  if (session.userId === 'guest' || session.role === 'guest') {
    return res.json({
      authenticated: true,
      user: {
        id: 'guest',
        name: 'Guest',
        role: 'guest',
      },
      allowedProfiles,
    });
  }

  const user = authCache.allowedUsers.find((u) => u.id === session.userId);
  if (!user) {
    return res.json({ authenticated: false, allowedProfiles });
  }

  res.json({
    authenticated: true,
    user: {
      id: user.id,
      name: user.name,
      role: user.role,
    },
    allowedProfiles,
  });
});

// Guest PIN login endpoint (default 1111)
app.post('/api/auth/guest-login', (req: Request, res: Response) => {
  const { pin } = req.body || {};
  if (!pin || typeof pin !== 'string') {
    return res.status(400).json({ error: 'PIN is required.' });
  }

  const effectiveGuestHash = authCache.guestPinHash || hashPin('1111');
  if (!verifyPin(pin.trim(), effectiveGuestHash)) {
    return res.status(401).json({ error: 'Incorrect Guest PIN. Access denied.' });
  }

  const token = crypto.randomBytes(32).toString('hex');
  // Guest sessions last 24h
  authCache.sessions[token] = {
    userId: 'guest',
    role: 'guest',
    expiresAt: Date.now() + 24 * 60 * 60 * 1000,
  };
  saveAuthData();

  res.json({
    success: true,
    token,
    user: {
      id: 'guest',
      name: 'Guest',
      role: 'guest',
    },
  });
});

// Owner Login endpoint (Username + Password for Dima and Masha, with PIN fallback)
app.post(['/api/auth/owner-login', '/api/auth/login'], (req: Request, res: Response) => {
  const { username, password, userId, pin, passcode, rememberMe } = req.body || {};

  let matchedUser: AllowedUser | undefined;

  const inputIdentifier = (username || userId || '').trim().toLowerCase();
  const inputSecret = (password || pin || '').trim();

  // 1. Username + Password check for Dima and Masha
  if (inputIdentifier && inputSecret) {
    const user = authCache.allowedUsers.find(
      (u) => u.id.toLowerCase() === inputIdentifier || u.name.toLowerCase() === inputIdentifier
    );
    if (user && verifyPin(inputSecret, user.pinHash)) {
      matchedUser = user;
    }
  }

  // 2. Check family passcode fallback
  if (!matchedUser && (passcode || inputSecret) && verifyPin(passcode || inputSecret, authCache.familyPasscodeHash)) {
    matchedUser = inputIdentifier
      ? authCache.allowedUsers.find((u) => u.id.toLowerCase() === inputIdentifier || u.name.toLowerCase() === inputIdentifier)
      : authCache.allowedUsers.find((u) => u.id === 'dima') || authCache.allowedUsers[0];
  }

  // 3. Fallback: single PIN matching user without username
  if (!matchedUser && inputSecret && !inputIdentifier) {
    const user = authCache.allowedUsers.find((u) => verifyPin(inputSecret, u.pinHash));
    if (user) {
      matchedUser = user;
    }
  }

  if (!matchedUser) {
    return res.status(401).json({ error: 'Invalid username or password. Access denied.' });
  }

  // Generate secure token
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
app.post(['/api/settings/guest-pin', '/api/auth/update-guest-pin'], requireAuth, (req: Request, res: Response) => {
  const currentUser = (req as any).user;
  if (!currentUser || currentUser.role !== 'admin') {
    return res.status(403).json({ error: 'Only owners (Dima and Masha) can update the Guest PIN.' });
  }

  const { newPin } = req.body || {};
  if (!newPin || typeof newPin !== 'string' || newPin.trim().length < 4) {
    return res.status(400).json({ error: 'Guest PIN must be at least 4 digits.' });
  }

  authCache.guestPinHash = hashPin(newPin.trim());
  saveAuthData();

  res.json({ success: true, message: 'Guest PIN updated successfully.' });
});

// Get Guest PIN configuration info (Owner only)
app.get(['/api/settings/guest-pin', '/api/auth/guest-pin-info'], requireAuth, (req: Request, res: Response) => {
  const currentUser = (req as any).user;
  if (!currentUser || currentUser.role !== 'admin') {
    return res.status(403).json({ error: 'Only owners can access PIN configuration.' });
  }

  res.json({
    configured: Boolean(authCache.guestPinHash),
    defaultPinIsActive: verifyPin('1111', authCache.guestPinHash || hashPin('1111')),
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

// Allowed users management (requires auth)
app.get('/api/auth/allowed-users', requireAuth, (req: Request, res: Response) => {
  const users = authCache.allowedUsers.map((u) => ({
    id: u.id,
    name: u.name,
    role: u.role,
    createdAt: u.createdAt,
    hasPin: Boolean(u.pinHash),
  }));
  res.json({
    users,
    familyPasscodeSet: Boolean(authCache.familyPasscodeHash),
  });
});

// Update PIN (requires auth)
app.post('/api/auth/update-pin', requireAuth, (req: Request, res: Response) => {
  const currentUser = (req as any).user as AllowedUser;
  const { targetUserId, oldPin, newPin } = req.body;

  if (!newPin || newPin.trim().length < 4) {
    return res.status(400).json({ error: 'PIN/Passcode must be at least 4 characters.' });
  }

  const targetId = targetUserId || currentUser.id;
  const targetUser = authCache.allowedUsers.find((u) => u.id === targetId);

  if (!targetUser) {
    return res.status(404).json({ error: 'User not found.' });
  }

  // Non-admins can only change their own PIN with correct oldPin
  if (targetId === currentUser.id && currentUser.role !== 'admin') {
    if (targetUser.pinHash && !verifyPin(oldPin || '', targetUser.pinHash)) {
      return res.status(401).json({ error: 'Existing PIN is incorrect.' });
    }
  }

  targetUser.pinHash = hashPin(newPin.trim());
  saveAuthData();

  res.json({ success: true, message: `PIN updated for ${targetUser.name}.` });
});

// Add newly allowed person (requires auth, admin only)
app.post('/api/auth/add-user', requireAuth, (req: Request, res: Response) => {
  const currentUser = (req as any).user as AllowedUser;
  if (currentUser.role !== 'admin') {
    return res.status(403).json({ error: 'Only admins (Dima/Masha) can invite new users.' });
  }

  const { name, pin, role } = req.body;
  if (!name?.trim() || !pin?.trim()) {
    return res.status(400).json({ error: 'Name and initial PIN are required.' });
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
app.delete('/api/auth/remove-user/:id', requireAuth, (req: Request, res: Response) => {
  const currentUser = (req as any).user as AllowedUser;
  if (currentUser.role !== 'admin') {
    return res.status(403).json({ error: 'Only admins can remove users.' });
  }

  const targetId = req.params.id;
  if (targetId === 'dima' || targetId === 'masha') {
    return res.status(400).json({ error: 'Cannot remove primary library owners (Dima and Masha).' });
  }

  authCache.allowedUsers = authCache.allowedUsers.filter((u) => u.id !== targetId);
  // Clear any sessions for removed user
  for (const [token, sess] of Object.entries(authCache.sessions)) {
    if (sess.userId === targetId) {
      delete authCache.sessions[token];
    }
  }
  saveAuthData();

  res.json({ success: true, message: 'User removed from allowed list.' });
});

// Update family passcode (admin only)
app.post('/api/auth/update-family-passcode', requireAuth, (req: Request, res: Response) => {
  const currentUser = (req as any).user as AllowedUser;
  if (currentUser.role !== 'admin') {
    return res.status(403).json({ error: 'Only admins can update the family passcode.' });
  }

  const { newPasscode } = req.body;
  if (!newPasscode || newPasscode.trim().length < 6) {
    return res.status(400).json({ error: 'Family passcode must be at least 6 characters.' });
  }

  authCache.familyPasscodeHash = hashPin(newPasscode.trim());
  saveAuthData();

  res.json({ success: true, message: 'Family passcode updated successfully.' });
});

// ================= BOOK API ROUTES (PROTECTED) =================

// Export current library data directly from Firestore DB as CSV
app.get(['/api/books/export-csv', '/api/export-csv', '/api/export/csv'], requireAuth, async (req: Request, res: Response) => {
  try {
    const db = getFirestoreDb();
    let books: Book[] = [];

    // Query Firestore collection directly to ensure we get live current data from db
    if (db) {
      try {
        const booksCol = collection(db, 'books');
        const snapshot = await getDocs(booksCol);
        if (!snapshot.empty) {
          snapshot.forEach((docSnap) => {
            books.push(docSnap.data() as Book);
          });
          console.log(`[Export CSV] Fetched ${books.length} books directly from Cloud Firestore.`);
        }
      } catch (dbErr) {
        console.warn('[Export CSV] Firestore query warning, falling back to local cache:', dbErr);
      }
    }

    // Fallback if Firestore query returned 0 books or failed
    if (books.length === 0) {
      books = [...booksCache];
    }

    // Primary Sort: Author (Russian locale aware), then Title
    books.sort((a, b) => {
      const authorComp = (a.author || '').localeCompare(b.author || '', 'ru', { sensitivity: 'base' });
      if (authorComp !== 0) return authorComp;
      return (a.title || '').localeCompare(b.title || '', 'ru', { sensitivity: 'base' });
    });

    // Helper to escape CSV values according to RFC 4180
    const escapeCsv = (val: any): string => {
      if (val === null || val === undefined) return '';
      const str = String(val);
      if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const headers = [
      'Author',
      'Title',
      'Language',
      'Genre',
      'Dima Status',
      'Dima Date Finished',
      'Masha Status',
      'Masha Date Finished',
      'ISBN',
      'Description',
      'Notes',
      'Cover URL',
      'ID',
      'Created At',
      'Updated At',
    ];

    const rows = books.map((b) => [
      b.author || '',
      b.title || '',
      b.language || 'Russian',
      b.genre || '',
      b.dimaStatus || 'Not Read',
      b.dimaDateFinished || '',
      b.mashaStatus || 'Not Read',
      b.mashaDateFinished || '',
      b.isbn || '',
      b.description || '',
      b.notes || '',
      b.coverUrl || '',
      b.id || '',
      b.createdAt || '',
      b.updatedAt || '',
    ]);

    // Prepend UTF-8 Byte Order Mark (\uFEFF) so Excel & Google Sheets correctly decode Cyrillic & German characters
    const csvContent =
      '\uFEFF' +
      [
        headers.map(escapeCsv).join(','),
        ...rows.map((row) => row.map(escapeCsv).join(',')),
      ].join('\r\n');

    const today = new Date().toISOString().split('T')[0];
    const filename = `home_library_${today}.csv`;

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Books-Count', String(books.length));
    res.setHeader('X-Source', db ? 'firestore' : 'cache');
    res.status(200).send(csvContent);
  } catch (err: any) {
    console.error('[Export CSV] Error generating CSV:', err);
    res.status(500).json({ error: 'Failed to export library to CSV: ' + err.message });
  }
});

// Get all books directly from Cloud Firestore database
app.get('/api/books', requireAuth, async (req: Request, res: Response) => {
  const role = (req as any).user?.role;
  try {
    const db = getFirestoreDb();
    if (db) {
      const booksCol = collection(db, 'books');
      const snapshot = await getDocs(booksCol);
      if (!snapshot.empty) {
        const remoteBooks: Book[] = [];
        snapshot.forEach((docSnap) => {
          remoteBooks.push(normalizeBook(docSnap.data()));
        });
        remoteBooks.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
        booksCache = remoteBooks;

        // Keep local backup file synced
        try {
          if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
          fs.writeFileSync(DATA_FILE, JSON.stringify(booksCache, null, 2));
        } catch {}

        // Trigger localization in background for Owner
        batchTriggerLocalizationIfOwner(role, 'books', booksCache);

        return res.json(booksCache.map((b) => sanitizeBookForRole(b, role)));
      }
    }
  } catch (err) {
    console.warn('[Firestore] Error querying books directly from database, falling back to cache:', err);
  }
  // Trigger localization in background for Owner
  batchTriggerLocalizationIfOwner(role, 'books', booksCache);
  res.json(booksCache.map((b) => sanitizeBookForRole(b, role)));
});

// Get single book directly from Cloud Firestore database
app.get('/api/books/:id', requireAuth, async (req: Request, res: Response) => {
  const role = (req as any).user?.role;
  let book: Book | undefined;
  try {
    const db = getFirestoreDb();
    if (db) {
      const bookSnap = await getDoc(doc(db, 'books', req.params.id));
      if (bookSnap.exists()) {
        book = normalizeBook(bookSnap.data());
      }
    }
  } catch (err) {
    console.warn(`[Firestore] Error querying book ${req.params.id} directly from db:`, err);
  }
  if (!book) {
    book = booksCache.find((b) => b.id === req.params.id);
  }
  if (!book) {
    return res.status(404).json({ error: 'Book not found' });
  }

  // Trigger localization on view by Owner (Section 3)
  triggerLocalizationIfOwner(role, 'books', book);

  res.json(sanitizeBookForRole(book, role));
});

// Quick Add (only title & author required, coverUrl optional)
app.post('/api/books/quick-add', requireAuth, async (req: Request, res: Response) => {
  const role = (req as any).user?.role;
  const { title, author, genre, language, coverUrl, externalCoverUrl } = req.body;
  if (!title?.trim() || !author?.trim()) {
    return res.status(400).json({ error: 'Title and Author are mandatory.' });
  }

  const initialCover = (coverUrl || externalCoverUrl || '').trim();

  const newBook: Book = {
    id: 'book_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
    title: title.trim(),
    author: author.trim(),
    language: language?.trim() || 'Russian', // Default rule
    genre: genre?.trim() || '',
    coverUrl: initialCover || undefined,
    externalCoverUrl: initialCover || null,
    localCoverPath: null,
    localizationFailed: false,
    dimaStatus: 'Not Read',
    mashaStatus: 'Not Read',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  booksCache.unshift(newBook);
  saveBooks();

  try {
    await persistBookToFirestore(newBook);
  } catch (err) {
    console.error(`[Firestore] Failed to persist new book ${newBook.id}:`, err);
  }

  // Trigger localization if Owner
  if (initialCover) {
    triggerLocalizationIfOwner(role, 'books', newBook);
  } else {
    // Try fetching cover in background if not already provided
    tryFetchCover(newBook.title, newBook.author).then(async (fetchedUrl) => {
      if (fetchedUrl) {
        newBook.coverUrl = fetchedUrl;
        newBook.externalCoverUrl = fetchedUrl;
        saveBooks();
        try {
          await persistBookToFirestore(newBook);
          triggerLocalizationIfOwner(role, 'books', newBook);
        } catch (err) {
          console.error(`[Firestore] Failed to persist updated cover:`, err);
        }
      }
    });
  }

  res.status(201).json(newBook);
});

// Full Add book
app.post('/api/books', requireAuth, async (req: Request, res: Response) => {
  const role = (req as any).user?.role;
  const {
    title,
    author,
    language,
    genre,
    coverUrl,
    externalCoverUrl,
    dimaStatus,
    mashaStatus,
    dimaDateFinished,
    mashaDateFinished,
    isbn,
    notes,
    description,
  } = req.body;

  if (!title?.trim() || !author?.trim()) {
    return res.status(400).json({ error: 'Title and Author are mandatory.' });
  }

  const dStatus = dimaStatus || 'Not Read';
  const mStatus = mashaStatus || 'Not Read';
  const today = getTodayString();
  const initialCover = (coverUrl || externalCoverUrl || '').trim();

  const newBook: Book = {
    id: 'book_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
    title: title.trim(),
    author: author.trim(),
    language: language?.trim() ? language.trim() : 'Russian',
    genre: genre ? genre.trim() : '',
    coverUrl: initialCover,
    externalCoverUrl: initialCover || null,
    localCoverPath: null,
    localizationFailed: false,
    description: description?.trim() || '',
    dimaStatus: dStatus,
    mashaStatus: mStatus,
    dimaDateFinished: dStatus === 'Finished' ? (dimaDateFinished || today) : undefined,
    mashaDateFinished: mStatus === 'Finished' ? (mashaDateFinished || today) : undefined,
    isbn: isbn?.trim() || '',
    notes: notes?.trim() || '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  booksCache.unshift(newBook);
  saveBooks();

  try {
    await persistBookToFirestore(newBook);
  } catch (err) {
    console.error(`[Firestore] Failed to persist new book ${newBook.id}:`, err);
  }

  // Trigger localization if Owner
  if (initialCover) {
    triggerLocalizationIfOwner(role, 'books', newBook);
  } else {
    // If no cover, try to fetch in background
    tryFetchCover(newBook.title, newBook.author, newBook.isbn).then(async (foundCover) => {
      if (foundCover) {
        newBook.coverUrl = foundCover;
        newBook.externalCoverUrl = foundCover;
        saveBooks();
        try {
          await persistBookToFirestore(newBook);
          triggerLocalizationIfOwner(role, 'books', newBook);
        } catch (err) {
          console.error(`[Firestore] Failed to persist updated cover:`, err);
        }
      }
    });
  }

  res.status(201).json(newBook);
});

// Update book
app.put('/api/books/:id', requireAuth, async (req: Request, res: Response) => {
  const role = (req as any).user?.role;
  const index = booksCache.findIndex((b) => b.id === req.params.id);
  if (index === -1) {
    return res.status(404).json({ error: 'Book not found' });
  }

  const existing = booksCache[index];
  const updates = req.body;
  const today = getTodayString();

  // Handle Dima status change timestamp rule
  let dimaDateFinished = updates.dimaDateFinished !== undefined ? updates.dimaDateFinished : existing.dimaDateFinished;
  if (updates.dimaStatus && updates.dimaStatus !== existing.dimaStatus) {
    if (updates.dimaStatus === 'Finished' && !dimaDateFinished) {
      dimaDateFinished = today;
    } else if (updates.dimaStatus !== 'Finished') {
      dimaDateFinished = undefined;
    }
  }

  // Handle Masha status change timestamp rule
  let mashaDateFinished = updates.mashaDateFinished !== undefined ? updates.mashaDateFinished : existing.mashaDateFinished;
  if (updates.mashaStatus && updates.mashaStatus !== existing.mashaStatus) {
    if (updates.mashaStatus === 'Finished' && !mashaDateFinished) {
      mashaDateFinished = today;
    } else if (updates.mashaStatus !== 'Finished') {
      mashaDateFinished = undefined;
    }
  }

  // Language default to Russian rule
  let language = updates.language !== undefined ? updates.language : existing.language;
  if (!language || !language.trim()) {
    language = 'Russian';
  }

  const newCoverUrl = updates.coverUrl !== undefined ? updates.coverUrl.trim() : existing.coverUrl;
  const isCoverChanged = updates.coverUrl !== undefined && updates.coverUrl.trim() !== (existing.coverUrl || '');

  const updatedBook: Book = {
    ...existing,
    ...updates,
    language: language.trim(),
    coverUrl: newCoverUrl,
    externalCoverUrl: isCoverChanged
      ? (newCoverUrl || null)
      : (updates.externalCoverUrl !== undefined ? updates.externalCoverUrl : existing.externalCoverUrl || existing.coverUrl || null),
    localCoverPath: isCoverChanged
      ? null
      : (updates.localCoverPath !== undefined ? updates.localCoverPath : existing.localCoverPath || null),
    localizationFailed: isCoverChanged
      ? false
      : (updates.localizationFailed !== undefined ? updates.localizationFailed : existing.localizationFailed || false),
    dimaDateFinished,
    mashaDateFinished,
    updatedAt: new Date().toISOString(),
  };

  booksCache[index] = updatedBook;
  saveBooks();

  try {
    await persistBookToFirestore(updatedBook);
  } catch (err: any) {
    console.error(`[Firestore] Failed to persist updated book ${updatedBook.id}:`, err);
  }

  // Trigger localization if cover changed or localCoverPath is missing
  if (isCoverChanged || (!updatedBook.localCoverPath && updatedBook.externalCoverUrl)) {
    triggerLocalizationIfOwner(role, 'books', updatedBook);
  }

  res.json(updatedBook);
});

// Delete book
app.delete('/api/books/:id', requireAuth, async (req: Request, res: Response) => {
  const initialLength = booksCache.length;
  booksCache = booksCache.filter((b) => b.id !== req.params.id);
  if (booksCache.length === initialLength) {
    return res.status(404).json({ error: 'Book not found' });
  }
  saveBooks();
  try {
    await deleteBookFromFirestore(req.params.id);
  } catch (err) {
    console.error(`[Firestore] Failed to delete book ${req.params.id}:`, err);
  }
  res.json({ success: true, message: 'Book deleted' });
});

// Russian edition cover lookup from FantLab (Laboratoriya Fantastiki - comprehensive Russian editions catalog)
async function findFantlabCover(title: string, author: string): Promise<string | null> {
  const cleanTitle = title.trim();
  const cleanAuthor = author.trim();
  if (!cleanTitle) return null;

  const queries = [
    `${cleanTitle} ${cleanAuthor}`.trim(),
    cleanTitle,
  ];

  for (const q of queries) {
    try {
      const res = await fetch(`https://api.fantlab.ru/search-works?q=${encodeURIComponent(q)}`, {
        headers: { 'User-Agent': 'HomeLibraryApp/1.0 (library@local.app)' },
        signal: AbortSignal.timeout(3500),
      });
      if (!res.ok) continue;
      const data = (await res.json()) as any;
      const matches = data.matches || [];
      if (!matches.length) continue;

      // Check matches for picture edition ID
      for (const m of matches.slice(0, 6)) {
        const picId = m.pic_edition_id || m.pic_edition_id_auto;
        if (picId && Number(picId) > 0) {
          return `https://fantlab.ru/images/editions/big/${picId}`;
        }
      }

      // If no direct pic_edition_id, check work endpoint for first match
      const workId = matches[0]?.work_id;
      if (workId) {
        const workRes = await fetch(`https://api.fantlab.ru/work/${workId}`, {
          headers: { 'User-Agent': 'HomeLibraryApp/1.0 (library@local.app)' },
          signal: AbortSignal.timeout(3000),
        });
        if (workRes.ok) {
          const workData = (await workRes.json()) as any;
          const imgPath = workData.image || workData.image_preview;
          if (imgPath) {
            const cleanPath = imgPath.split('?')[0];
            return `https://fantlab.ru${cleanPath}`;
          }
        }
      }
    } catch {
      // continue
    }
  }
  return null;
}

// Wikipedia book cover search helper
async function findWikipediaCover(title: string, author: string): Promise<string | null> {
  const cleanTitle = title.trim();
  const cleanAuthor = author.trim();
  if (!cleanTitle) return null;

  const isCyrillic = /[\u0400-\u04FF]/.test(cleanTitle) || /[\u0400-\u04FF]/.test(cleanAuthor);
  const wikiLangs = isCyrillic ? ['ru'] : ['en', 'ru'];

  for (const lang of wikiLangs) {
    const titlesToTry = [
      cleanTitle,
      `${cleanTitle} (роман)`,
      `${cleanTitle} (книга)`,
      `${cleanTitle} (повесть)`,
      `${cleanTitle} (novel)`,
      `${cleanTitle} (book)`,
    ];

    for (const t of titlesToTry) {
      try {
        const url = `https://${lang}.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(t)}&prop=images|pageimages&pithumbsize=600&format=json`;
        const res = await fetch(url, {
          headers: { 'User-Agent': 'HomeLibraryApp/1.0 (library@local.app)' },
          signal: AbortSignal.timeout(3000),
        });
        if (!res.ok) continue;
        const data = (await res.json()) as any;
        const page = Object.values(data.query?.pages || {})[0] as any;
        if (!page || page.pageid === undefined) continue;

        // If thumbnail exists and is not a generic wiki icon
        if (
          page.thumbnail?.source &&
          !/icon|flag|symbol|wikimedia/i.test(page.thumbnail.source)
        ) {
          return page.thumbnail.source;
        }

        // Check embedded images on page
        const images = page.images || [];
        for (const img of images) {
          const imgTitle = img.title as string;
          if (
            /cover|обложка|witness|книга|novel|edition|first/i.test(imgTitle) &&
            !/flag|icon|star|symbol|edit|logo/i.test(imgTitle)
          ) {
            const infoUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(imgTitle)}&prop=imageinfo&iiprop=url&iiurlwidth=600&format=json`;
            const infoRes = await fetch(infoUrl, {
              headers: { 'User-Agent': 'HomeLibraryApp/1.0 (library@local.app)' },
              signal: AbortSignal.timeout(3000),
            });
            const infoData = (await infoRes.json()) as any;
            const imgPage = Object.values(infoData.query?.pages || {})[0] as any;
            const thumb = imgPage?.imageinfo?.[0]?.thumburl || imgPage?.imageinfo?.[0]?.url;
            if (thumb) return thumb;
          }
        }
      } catch {
        // continue
      }
    }
  }
  return null;
}

// Helper cover fetcher function
async function tryFetchCover(title: string, author: string, isbn?: string): Promise<string | null> {
  const cleanTitle = (title || '').trim();
  const cleanAuthor = (author || '').trim();
  const isCyrillic = /[\u0400-\u04FF]/.test(cleanTitle) || /[\u0400-\u04FF]/.test(cleanAuthor);

  // 1. If Cyrillic, prioritize Russian databases so we get the Russian cover edition!
  if (isCyrillic && cleanTitle) {
    try {
      const flCover = await findFantlabCover(cleanTitle, cleanAuthor);
      if (flCover) {
        return flCover;
      }
    } catch {
      // continue
    }

    try {
      const ruWikiCover = await findWikipediaCover(cleanTitle, cleanAuthor);
      if (ruWikiCover) {
        return ruWikiCover;
      }
    } catch {
      // continue
    }
  }

  // 2. If ISBN provided, try OpenLibrary ISBN cover
  if (isbn) {
    const cleanIsbn = isbn.replace(/[^0-9X]/gi, '');
    if (cleanIsbn) {
      try {
        const testRes = await fetch(`https://covers.openlibrary.org/b/isbn/${cleanIsbn}-M.jpg?default=false`, {
          method: 'HEAD',
          signal: AbortSignal.timeout(3000),
        });
        if (testRes.ok) {
          return `https://covers.openlibrary.org/b/isbn/${cleanIsbn}-M.jpg`;
        }
      } catch {
        // continue
      }
    }
  }

  // 3. For non-Cyrillic books or as fallback, try Wikipedia
  if (!isCyrillic && cleanTitle) {
    try {
      const wikiCover = await findWikipediaCover(cleanTitle, cleanAuthor);
      if (wikiCover) {
        return wikiCover;
      }
    } catch {
      // continue
    }
  }

  // 4. Try Google Books API
  try {
    const gQuery = `${cleanTitle} ${cleanAuthor}`.trim();
    if (gQuery) {
      const gUrl = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(gQuery)}&maxResults=4`;
      const gRes = await fetch(gUrl, { signal: AbortSignal.timeout(3000) });
      if (gRes.ok) {
        const gData: any = await gRes.json();
        const itemWithImage = gData.items?.find((it: any) => it.volumeInfo?.imageLinks?.thumbnail || it.volumeInfo?.imageLinks?.smallThumbnail);
        if (itemWithImage) {
          let imgUrl = itemWithImage.volumeInfo.imageLinks.thumbnail || itemWithImage.volumeInfo.imageLinks.smallThumbnail;
          imgUrl = imgUrl.replace('http://', 'https://');
          return imgUrl;
        }
      }
    }
  } catch {
    // continue
  }

  // 5. Try Open Library search with short timeout
  try {
    const query = `${cleanTitle} ${cleanAuthor}`.trim();
    if (query) {
      const olUrl = `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=4`;
      const olRes = await fetch(olUrl, {
        headers: { 'User-Agent': 'HomeLibraryApp/1.0' },
        signal: AbortSignal.timeout(4000),
      });
      if (olRes.ok) {
        const olData: any = await olRes.json();
        const docWithCover = olData.docs?.find((d: any) => d.cover_i);
        if (docWithCover?.cover_i) {
          return `https://covers.openlibrary.org/b/id/${docWithCover.cover_i}-M.jpg`;
        }
      }
    }
  } catch {
    // Ignore error
  }

  return null;
}

// Cover search lookup endpoint - supports POST (clean JSON payload, no URL encoding issues) and GET
app.post('/api/lookup-cover', async (req: Request, res: Response) => {
  const { title = '', author = '', isbn = '' } = req.body || {};
  if (!title && !author && !isbn) {
    return res.status(400).json({ error: 'Provide title, author, or isbn' });
  }
  const coverUrl = await tryFetchCover(String(title), String(author), String(isbn));
  res.json({ coverUrl });
});

app.get('/api/lookup-cover', async (req: Request, res: Response) => {
  let title = (req.query.title as string) || '';
  let author = (req.query.author as string) || '';
  let isbn = (req.query.isbn as string) || '';

  try {
    if (title.includes('%')) title = decodeURIComponent(title);
    if (author.includes('%')) author = decodeURIComponent(author);
  } catch {
    // Already decoded
  }

  if (!title && !author && !isbn) {
    return res.status(400).json({ error: 'Provide title, author, or isbn' });
  }

  const coverUrl = await tryFetchCover(title, author, isbn);
  res.json({ coverUrl });
});

// ISBN lookup endpoint (public book metadata proxy)
app.get('/api/lookup-isbn', async (req: Request, res: Response) => {
  const isbn = ((req.query.isbn as string) || '').replace(/[^0-9X]/gi, '');
  if (!isbn) {
    return res.status(400).json({ error: 'Valid ISBN is required' });
  }

  try {
    // 1. Try OpenLibrary ISBN
    const olUrl = `https://openlibrary.org/isbn/${isbn}.json`;
    const olRes = await fetch(olUrl, { headers: { 'User-Agent': 'HomeLibraryApp/1.0' } });
    if (olRes.ok) {
      const olData: any = await olRes.json();
      let authorName = '';
      if (olData.authors && olData.authors.length > 0) {
        try {
          const authorRes = await fetch(`https://openlibrary.org${olData.authors[0].key}.json`);
          if (authorRes.ok) {
            const authorData: any = await authorRes.json();
            authorName = authorData.name || '';
          }
        } catch {
          // ignore
        }
      }

      const coverUrl = `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg`;
      return res.json({
        title: olData.title || '',
        author: authorName,
        isbn,
        coverUrl,
        language: 'Russian',
      });
    }

    // 2. Try OpenLibrary Search
    const searchUrl = `https://openlibrary.org/search.json?isbn=${isbn}`;
    const searchRes = await fetch(searchUrl, { headers: { 'User-Agent': 'HomeLibraryApp/1.0' } });
    if (searchRes.ok) {
      const sData: any = await searchRes.json();
      if (sData.docs && sData.docs.length > 0) {
        const doc = sData.docs[0];
        const coverUrl = doc.cover_i
          ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`
          : `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg`;
        return res.json({
          title: doc.title || '',
          author: doc.author_name?.[0] || '',
          isbn,
          coverUrl,
          language: doc.language?.[0] ? (doc.language[0] === 'rus' ? 'Russian' : doc.language[0] === 'eng' ? 'English' : 'Russian') : 'Russian',
        });
      }
    }

    res.status(404).json({ error: 'Book not found for ISBN ' + isbn });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to query ISBN: ' + err.message });
  }
});

// Library statistics endpoint
app.get('/api/stats', requireAuth, (req: Request, res: Response) => {
  const isGuest = (req as any).user?.role === 'guest';
  const total = booksCache.length;
  const languages = Array.from(new Set(booksCache.map((b) => b.language || 'Russian')));
  const genres = Array.from(new Set(booksCache.map((b) => b.genre).filter(Boolean)));

  if (isGuest) {
    return res.json({
      total,
      languages,
      genres,
    });
  }

  const dimaFinished = booksCache.filter((b) => b.dimaStatus === 'Finished').length;
  const dimaReading = booksCache.filter((b) => b.dimaStatus === 'Reading Now').length;
  const dimaNotRead = booksCache.filter((b) => b.dimaStatus === 'Not Read').length;

  const mashaFinished = booksCache.filter((b) => b.mashaStatus === 'Finished').length;
  const mashaReading = booksCache.filter((b) => b.mashaStatus === 'Reading Now').length;
  const mashaNotRead = booksCache.filter((b) => b.mashaStatus === 'Not Read').length;

  res.json({
    total,
    dima: {
      finished: dimaFinished,
      reading: dimaReading,
      notRead: dimaNotRead,
    },
    masha: {
      finished: mashaFinished,
      reading: mashaReading,
      notRead: mashaNotRead,
    },
    languages,
    genres,
  });
});

// ================= VINYL COLLECTION API ROUTES =================

// Get all vinyl records directly from Firestore DB
app.get('/api/vinyls', requireAuth, async (req: Request, res: Response) => {
  const role = (req as any).user?.role;
  try {
    const list = await getAllVinyls();
    // Trigger localization in background for Owner
    batchTriggerLocalizationIfOwner(role, 'vinyls', list);
    res.json(list.map((v) => sanitizeVinylForRole(v, role)));
  } catch (err: any) {
    console.error('Error fetching vinyls:', err);
    res.status(500).json({ error: 'Failed to fetch vinyl collection: ' + err.message });
  }
});

// Get vinyl collection statistics (total count, investment sum, avg price)
app.get('/api/vinyls/stats', requireAuth, async (req: Request, res: Response) => {
  const isGuest = (req as any).user?.role === 'guest';
  try {
    const list = await getAllVinyls();
    const totalCount = list.length;

    if (isGuest) {
      // Mask financial totals from guests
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

// Export Vinyl Collection as CSV
app.get('/api/vinyls/export-csv', requireAuth, async (req: Request, res: Response) => {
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
app.get('/api/vinyls/:id', requireAuth, async (req: Request, res: Response) => {
  const role = (req as any).user?.role;
  try {
    const item = await getVinylById(req.params.id);
    if (!item) {
      return res.status(404).json({ error: 'Vinyl record not found' });
    }
    // Trigger localization on view by Owner (Section 3)
    triggerLocalizationIfOwner(role, 'vinyls', item);

    res.json(sanitizeVinylForRole(item, role));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Search album cover art via music metadata API (iTunes + MusicBrainz)
app.post('/api/vinyls/lookup-cover', requireAuth, async (req: Request, res: Response) => {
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
app.post('/api/vinyls', requireAuth, async (req: Request, res: Response) => {
  const role = (req as any).user?.role;
  const { artist, title, price, coverUrl, dateAdded } = req.body || {};

  if (!artist?.trim() || !title?.trim()) {
    return res.status(400).json({ error: 'Artist and Album Title are mandatory.' });
  }

  try {
    const parsedPrice =
      price !== undefined && price !== null && price !== ''
        ? Number(String(price).replace(',', '.'))
        : null;

    const created = await addVinyl({
      artist: artist.trim(),
      title: title.trim(),
      price: isNaN(parsedPrice as number) ? null : parsedPrice,
      coverUrl: coverUrl?.trim() || '',
      dateAdded: dateAdded?.trim() || undefined,
    });

    // Trigger localization on item creation by Owner (Section 3)
    triggerLocalizationIfOwner(role, 'vinyls', created);

    res.status(201).json(created);
  } catch (err: any) {
    console.error('Error creating vinyl:', err);
    res.status(500).json({ error: 'Failed to create vinyl: ' + err.message });
  }
});

// Update vinyl record
app.put('/api/vinyls/:id', requireAuth, async (req: Request, res: Response) => {
  const role = (req as any).user?.role;
  const { artist, title, price, coverUrl, dateAdded } = req.body || {};

  try {
    const updates: any = {};
    if (artist !== undefined) updates.artist = String(artist).trim();
    if (title !== undefined) updates.title = String(title).trim();
    if (coverUrl !== undefined) updates.coverUrl = String(coverUrl).trim();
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

    // Trigger localization if cover changed or localCoverPath is missing
    triggerLocalizationIfOwner(role, 'vinyls', updated);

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

// ================= BOARD GAMES MODULE API ROUTES =================

// Get all board games
app.get('/api/games', requireAuth, async (req: Request, res: Response) => {
  const role = (req as any).user?.role;
  try {
    const list = await getAllGames();
    // Trigger localization in background for Owner
    batchTriggerLocalizationIfOwner(role, 'games', list);
    res.json(list);
  } catch (err: any) {
    console.error('Error fetching games:', err);
    res.status(500).json({ error: 'Failed to fetch board games: ' + err.message });
  }
});

// Export games collection as CSV
app.get('/api/games/export-csv', requireAuth, async (req: Request, res: Response) => {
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
app.post('/api/games/lookup-cover', requireAuth, async (req: Request, res: Response) => {
  try {
    const { title } = req.body;
    if (!title || !title.trim()) {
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
app.get('/api/games/:id', requireAuth, async (req: Request, res: Response) => {
  const role = (req as any).user?.role;
  try {
    const game = await getGameById(req.params.id);
    if (!game) {
      return res.status(404).json({ error: 'Game not found' });
    }
    // Trigger localization on view by Owner (Section 3)
    triggerLocalizationIfOwner(role, 'games', game);

    res.json(game);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Add new board game
app.post('/api/games', requireAuth, async (req: Request, res: Response) => {
  const role = (req as any).user?.role;
  try {
    const { title, minPlayers, maxPlayers, playingTime, coverUrl, description } = req.body;
    if (!title || !title.trim()) {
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

    const created = await addGame({
      title,
      minPlayers: minP,
      maxPlayers: maxP,
      playingTime: time,
      coverUrl,
      description,
    });

    // Trigger localization on item creation by Owner (Section 3)
    triggerLocalizationIfOwner(role, 'games', created);

    res.status(201).json(created);
  } catch (err: any) {
    console.error('Error creating game:', err);
    res.status(500).json({ error: 'Failed to create game: ' + err.message });
  }
});

// Update board game
app.put('/api/games/:id', requireAuth, async (req: Request, res: Response) => {
  const role = (req as any).user?.role;
  try {
    const updates = req.body;
    const updated = await updateGame(req.params.id, updates);
    if (!updated) {
      return res.status(404).json({ error: 'Game not found' });
    }

    // Trigger localization if cover changed or localCoverPath missing
    triggerLocalizationIfOwner(role, 'games', updated);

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

// ================= MEDIA PROXY & OPTIMIZATION SERVICE ROUTES =================

// Direct media file server
app.use(
  '/media',
  express.static(path.join(process.cwd(), 'public', 'media'), {
    maxAge: '30d',
    immutable: true,
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.webp')) {
        res.setHeader('Content-Type', 'image/webp');
      }
    },
  })
);

function generateFallbackPlaceholderSvg(label: string, category: string): string {
  const safeLabel = (label || 'Media Item').slice(0, 30).replace(/[<>&"]/g, '');
  const safeCat = (category || 'Library').toUpperCase().replace(/[<>&"]/g, '');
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

app.get('/media/:collection/:file', async (req: Request, res: Response) => {
  const col = req.params.collection as MediaCollectionName;
  if (col !== 'books' && col !== 'vinyls' && col !== 'games') {
    res.setHeader('Content-Type', 'image/svg+xml');
    return res.status(404).send(generateFallbackPlaceholderSvg('Invalid Category', 'Error'));
  }

  const rawFile = req.params.file;
  const filePath = path.join(process.cwd(), 'public', 'media', col, rawFile);

  // Fast path: file already exists on local disk
  if (fs.existsSync(filePath)) {
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.sendFile(filePath);
  }

  // Extract ID by stripping file extension (e.g. book_64.webp -> book_64)
  const itemId = path.parse(rawFile).name;

  let item: any = null;
  let updateCallback: ((fields: any) => Promise<void>) | undefined;

  if (col === 'books') {
    item = booksCache.find((b) => b.id === itemId);
    if (!item) {
      const db = getFirestoreDb();
      if (db) {
        try {
          const snap = await getDoc(doc(db, 'books', itemId));
          if (snap.exists()) {
            item = normalizeBook(snap.data());
          }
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
    if (!item) {
      const db = getFirestoreDb();
      if (db) {
        try {
          const snap = await getDoc(doc(db, 'vinyls', itemId));
          if (snap.exists()) {
            item = { id: itemId, ...snap.data() };
          }
        } catch {}
      }
    }
    if (item) {
      updateCallback = async (fields) => {
        await updateVinyl(itemId, fields);
      };
    }
  } else if (col === 'games') {
    item = await getGameById(itemId);
    if (!item) {
      const db = getFirestoreDb();
      if (db) {
        try {
          const snap = await getDoc(doc(db, 'games', itemId));
          if (snap.exists()) {
            item = { id: itemId, ...snap.data() };
          }
        } catch {}
      }
    }
    if (item) {
      updateCallback = async (fields) => {
        await updateGame(itemId, fields);
      };
    }
  }

  // If item found, perform JIT optimization or fallback redirect
  if (item) {
    const outcome = await getOrGenerateLocalMedia(col, item, updateCallback);
    if (outcome.success && outcome.filePath && fs.existsSync(outcome.filePath)) {
      res.setHeader('Content-Type', 'image/webp');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return res.sendFile(outcome.filePath);
    }

    // If local conversion failed, redirect directly to original external URL
    if (outcome.redirectUrl) {
      return res.redirect(302, outcome.redirectUrl);
    }
  }

  // Graceful fallback SVG instead of breaking 404
  res.setHeader('Content-Type', 'image/svg+xml');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return res.send(generateFallbackPlaceholderSvg(item?.title || itemId, col));
});


// Media Localization Status (Owner Only)
app.get('/api/media/status', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user;
  if (!user || user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden: Media management is restricted to library owners.' });
  }

  const booksTotal = booksCache.length;
  const booksLocalized = booksCache.filter((b) => Boolean(b.localCoverPath)).length;
  const booksFailed = booksCache.filter((b) => Boolean(b.localizationFailed)).length;
  const booksPending = booksCache.filter((b) => (b.externalCoverUrl || b.coverUrl) && !b.localCoverPath && !b.localizationFailed).length;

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

  const queueInfo = getQueueStatus();

  res.json({
    total: booksTotal + vinylsTotal + gamesTotal,
    localized: booksLocalized + vinylsLocalized + gamesLocalized,
    pending: booksPending + vinylsPending + gamesPending,
    failed: booksFailed + vinylsFailed + gamesFailed,
    queue: queueInfo,
    collections: {
      books: { total: booksTotal, localized: booksLocalized, pending: booksPending, failed: booksFailed },
      vinyls: { total: vinylsTotal, localized: vinylsLocalized, pending: vinylsPending, failed: vinylsFailed },
      games: { total: gamesTotal, localized: gamesLocalized, pending: gamesPending, failed: gamesFailed },
    },
  });
});

// Trigger Localization on a single item (Owner Only, 403 for Guests)
app.post('/api/media/localize/:collection/:id', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user;
  if (!user || user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden: Only library owners can trigger image localization.' });
  }

  const col = req.params.collection as MediaCollectionName;
  const id = req.params.id;

  if (col !== 'books' && col !== 'vinyls' && col !== 'games') {
    return res.status(400).json({ error: 'Invalid collection. Must be books, vinyls, or games.' });
  }

  let item: any = null;
  let updateCallback: ((fields: any) => Promise<void>) | undefined;

  if (col === 'books') {
    item = booksCache.find((b) => b.id === id);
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

// Trigger Batch Localization across all collections (Owner Only, 403 for Guests)
app.post('/api/media/localize-all', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user;
  if (!user || user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden: Only library owners can trigger batch image localization.' });
  }

  let queuedCount = 0;

  // Queue books
  for (const b of booksCache) {
    const url = b.externalCoverUrl || b.coverUrl;
    if (url && !b.localCoverPath && !b.localizationFailed) {
      queueLocalization('books', b, async (fields) => {
        await updateBookDocument(b.id, fields);
      }).catch(() => {});
      queuedCount++;
    }
  }

  // Queue vinyls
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

  // Queue games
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

// Retry Failed Items (Owner Only, 403 for Guests)
app.post('/api/media/retry-failed', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user;
  if (!user || user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden: Only library owners can retry failed localizations.' });
  }

  let retriedCount = 0;

  for (const b of booksCache) {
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

// Download ZIP Archive of All Optimized Images (Owner Only, 403 for Guests)
app.get('/api/media/download-archive', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user;
  if (!user || user.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden: Downloading the media archive is restricted to library owners.' });
  }

  try {
    const mediaBaseDir = path.resolve(process.cwd(), 'public', 'media');
    const [vinyls, games] = await Promise.all([getAllVinyls(), getAllGames()]);
    const books = booksCache;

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

    // Pre-pass: Fetch and optimize any missing local WebP covers before zipping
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

    // Collect verified on-disk WebP files with collision-free Cyrillic-safe filenames
    const usedNames = new Set<string>();
    const filesToArchive: Array<{ filePath: string; entryName: string }> = [];

    for (const entry of allItems) {
      const safeId = path.basename(String(entry.item.id || ''));
      if (!safeId) continue;
      const resolvedFilePath = path.resolve(mediaBaseDir, entry.collection, `${safeId}.webp`);

      // Strict path confinement check inside public/media
      if (!resolvedFilePath.startsWith(mediaBaseDir + path.sep)) {
        continue;
      }

      if (fs.existsSync(resolvedFilePath)) {
        const entryName = buildUniqueArchiveEntryName(
          entry.folder,
          entry.nameParts,
          safeId,
          usedNames
        );
        filesToArchive.push({ filePath: resolvedFilePath, entryName });
      }
    }

    if (filesToArchive.length === 0) {
      return res.status(404).json({ error: 'No cover images are currently available to archive.' });
    }

    const today = getTodayString();
    const archiveFilename = `home_collection_images_${today}.zip`;

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${archiveFilename}"`);
    res.setHeader('X-Archive-File-Count', String(filesToArchive.length));
    res.setHeader('Cache-Control', 'no-store');

    // WebP files are already compressed; store mode streams quickly with minimal CPU/RAM overhead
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

// ================= VITE OR STATIC SERVING =================
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
