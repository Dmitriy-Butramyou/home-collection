import path from 'path';
import fs from 'fs';
import {
  getFirestoreDb,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  collection,
  getDocs,
  writeBatch,
} from './firebaseServer';
import { escapeCsvCell } from './security';
import { createAsyncJsonWriter } from './asyncFileStore';

export interface Game {
  id: string;
  title: string;
  minPlayers: number;
  maxPlayers: number;
  playingTime: number; // estimated average session duration in minutes
  coverUrl?: string;
  externalCoverUrl?: string | null;
  localCoverPath?: string | null;
  localizationFailed?: boolean;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

const DATA_DIR = path.join(process.cwd(), 'data');
const DATA_GAMES_FILE = path.join(DATA_DIR, 'games.json');
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const gamesWriter = createAsyncJsonWriter(DATA_GAMES_FILE);

// Initial seed games with accurate box art, player ranges, and session times
export const SEED_GAMES_DATA: Array<{
  title: string;
  minPlayers: number;
  maxPlayers: number;
  playingTime: number;
  coverUrl: string;
  description: string;
}> = [
  {
    title: 'Catan',
    minPlayers: 3,
    maxPlayers: 4,
    playingTime: 75,
    coverUrl: 'https://upload.wikimedia.org/wikipedia/en/a/a3/Catan-2015-boxart.jpg',
    description: 'Collect and trade resources to build roads, settlements, and cities on the island of Catan.',
  },
  {
    title: 'Ticket to Ride',
    minPlayers: 2,
    maxPlayers: 5,
    playingTime: 60,
    coverUrl: 'https://upload.wikimedia.org/wikipedia/en/9/92/Ticket_to_Ride_Board_Game_Box_EN.jpg',
    description: 'A cross-country train adventure connecting iconic cities across North America.',
  },
  {
    title: 'Carcassonne',
    minPlayers: 2,
    maxPlayers: 5,
    playingTime: 40,
    coverUrl: 'https://upload.wikimedia.org/wikipedia/en/7/76/Carcassonne-box-cover.jpg',
    description: 'Classic tile-placement game constructing medieval fortresses, roads, and monasteries.',
  },
  {
    title: 'Codenames',
    minPlayers: 2,
    maxPlayers: 8,
    playingTime: 15,
    coverUrl: 'https://upload.wikimedia.org/wikipedia/en/0/07/Codenames_game_box.jpg',
    description: 'Two rival spymasters give one-word clues pointing to secret agent code words.',
  },
  {
    title: 'Wingspan',
    minPlayers: 1,
    maxPlayers: 5,
    playingTime: 70,
    coverUrl: 'https://upload.wikimedia.org/wikipedia/en/2/27/Wingspan_Board_Game_Box_Art.png',
    description: 'Engine-building board game discovering and attracting beautiful birds to wildlife preserves.',
  },
  {
    title: 'Azul',
    minPlayers: 2,
    maxPlayers: 4,
    playingTime: 35,
    coverUrl: 'https://upload.wikimedia.org/wikipedia/en/1/1d/Azul_board_game_box_cover.jpg',
    description: 'Draft patterned ceramic tiles to decorate the walls of the Royal Palace of Evora.',
  },
  {
    title: '7 Wonders',
    minPlayers: 2,
    maxPlayers: 7,
    playingTime: 30,
    coverUrl: 'https://upload.wikimedia.org/wikipedia/en/2/22/7_Wonders_Box_Cover.jpg',
    description: 'Lead an ancient civilization, develop commercial routes, and erect architectural wonders.',
  },
  {
    title: 'Dixit',
    minPlayers: 3,
    maxPlayers: 6,
    playingTime: 30,
    coverUrl: 'https://upload.wikimedia.org/wikipedia/en/4/4b/Dixit_game_box.jpg',
    description: 'Enchanting storytelling card game filled with surreal, dreamlike artwork and poetic hints.',
  },
];

let gamesCache: Game[] = [];
let gamesCacheVersion = 1;
let lastGamesSyncAt = 0;
let inFlightGamesSync: Promise<Game[]> | null = null;

export function getGamesVersion(): number {
  return gamesCacheVersion;
}

// Clean object for Firestore (removes undefined properties)
function cleanGameForFirestore(game: Game): Record<string, any> {
  const cleaned: Record<string, any> = {};
  for (const [key, value] of Object.entries(game)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

export function loadGamesFromDisk(): Game[] {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(DATA_GAMES_FILE)) {
      const raw = fs.readFileSync(DATA_GAMES_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        gamesCache = parsed;
        return gamesCache;
      }
    }
  } catch (err) {
    console.error('[Games] Error reading games from disk:', err);
  }

  // Generate initial seed dataset
  const now = new Date().toISOString();
  gamesCache = SEED_GAMES_DATA.map((seed, idx) => ({
    id: `game_seed_${idx + 1}`,
    title: seed.title,
    minPlayers: seed.minPlayers,
    maxPlayers: seed.maxPlayers,
    playingTime: seed.playingTime,
    coverUrl: seed.coverUrl,
    description: seed.description,
    createdAt: now,
    updatedAt: now,
  }));

  saveGamesToDisk(gamesCache);
  return gamesCache;
}

export function saveGamesToDisk(games: Game[]): void {
  gamesCache = games;
  gamesCacheVersion++;
  gamesWriter.schedule(games);
}

// Persist single game to cloud Firestore
export async function persistGameToFirestore(game: Game): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;
  try {
    const gameRef = doc(db, 'games', game.id);
    const cleaned = cleanGameForFirestore(game);
    await setDoc(gameRef, cleaned);
    console.log(`[Firestore] Persisted game "${game.title}" (${game.id}) to cloud.`);
  } catch (err) {
    console.error(`[Firestore] Failed to persist game ${game.id}:`, err);
  }
}

// Delete game from cloud Firestore
export async function deleteGameFromFirestore(id: string): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;
  try {
    const gameRef = doc(db, 'games', id);
    await deleteDoc(gameRef);
    console.log(`[Firestore] Deleted game ${id} from cloud.`);
  } catch (err) {
    console.error(`[Firestore] Failed to delete game ${id}:`, err);
  }
}

// Bidirectional synchronization between disk and Firestore
export async function syncGamesWithFirestore(): Promise<void> {
  const db = getFirestoreDb();
  if (!db) {
    loadGamesFromDisk();
    return;
  }

  try {
    const gamesCollection = collection(db, 'games');
    const snapshot = await getDocs(gamesCollection);

    if (snapshot.empty) {
      console.log('[Firestore] No games found in cloud. Seeding from local catalog...');
      const localGames = loadGamesFromDisk();
      const batch = writeBatch(db);
      for (const g of localGames) {
        const ref = doc(db, 'games', g.id);
        batch.set(ref, cleanGameForFirestore(g));
      }
      await batch.commit();
      console.log(`[Firestore] Successfully seeded ${localGames.length} games to Firestore.`);
      lastGamesSyncAt = Date.now();
    } else {
      console.log(`[Firestore] Loaded ${snapshot.size} games from cloud database.`);
      const cloudGames: Game[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        cloudGames.push({
          id: docSnap.id,
          title: d.title || 'Untitled Game',
          minPlayers: Number(d.minPlayers) || 1,
          maxPlayers: Number(d.maxPlayers) || 4,
          playingTime: Number(d.playingTime) || 30,
          coverUrl: d.coverUrl || '',
          externalCoverUrl: d.externalCoverUrl !== undefined ? d.externalCoverUrl : (d.coverUrl || null),
          localCoverPath: d.localCoverPath !== undefined ? d.localCoverPath : null,
          localizationFailed: d.localizationFailed !== undefined ? d.localizationFailed : false,
          description: d.description || '',
          createdAt: d.createdAt || new Date().toISOString(),
          updatedAt: d.updatedAt || new Date().toISOString(),
        });
      });

      // Sort alphabetically by title
      cloudGames.sort((a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }));
      lastGamesSyncAt = Date.now();
      saveGamesToDisk(cloudGames);
    }
  } catch (err) {
    console.error('[Firestore] Error syncing games collection:', err);
    loadGamesFromDisk();
  }
}

// Retrieve all board games (cache-first with 5-minute Firestore TTL refresh)
export async function getAllGames(forceRefresh = false): Promise<Game[]> {
  if (gamesCache.length === 0) {
    loadGamesFromDisk();
  }

  const isFresh = lastGamesSyncAt > 0 && Date.now() - lastGamesSyncAt < CACHE_TTL_MS;
  if (!forceRefresh && isFresh) {
    return gamesCache;
  }

  const db = getFirestoreDb();
  if (!db) {
    return gamesCache;
  }

  if (inFlightGamesSync) {
    return inFlightGamesSync;
  }

  inFlightGamesSync = (async () => {
    try {
      const snap = await getDocs(collection(db, 'games'));
      if (!snap.empty) {
        const list: Game[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          list.push({
            id: docSnap.id,
            title: d.title || 'Untitled Game',
            minPlayers: Number(d.minPlayers) || 1,
            maxPlayers: Number(d.maxPlayers) || 4,
            playingTime: Number(d.playingTime) || 30,
            coverUrl: d.coverUrl || '',
            externalCoverUrl: d.externalCoverUrl !== undefined ? d.externalCoverUrl : (d.coverUrl || null),
            localCoverPath: d.localCoverPath !== undefined ? d.localCoverPath : null,
            localizationFailed: d.localizationFailed !== undefined ? d.localizationFailed : false,
            description: d.description || '',
            createdAt: d.createdAt || new Date().toISOString(),
            updatedAt: d.updatedAt || new Date().toISOString(),
          });
        });
        list.sort((a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }));
        lastGamesSyncAt = Date.now();
        saveGamesToDisk(list);
        return gamesCache;
      }
      lastGamesSyncAt = Date.now();
    } catch (err) {
      console.warn('[Games] Cloud refresh failed, serving in-memory cache:', err);
    } finally {
      inFlightGamesSync = null;
    }
    return gamesCache;
  })();

  return inFlightGamesSync;
}

// Get single game by ID (cache-first, single-doc Firestore fallback on miss)
export async function getGameById(id: string): Promise<Game | null> {
  if (gamesCache.length === 0) {
    loadGamesFromDisk();
  }
  const cached = gamesCache.find((g) => g.id === id);
  if (cached) return cached;

  const db = getFirestoreDb();
  if (db) {
    try {
      const docSnap = await getDoc(doc(db, 'games', id));
      if (docSnap.exists()) {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          title: d.title || 'Untitled Game',
          minPlayers: Number(d.minPlayers) || 1,
          maxPlayers: Number(d.maxPlayers) || 4,
          playingTime: Number(d.playingTime) || 30,
          coverUrl: d.coverUrl || '',
          externalCoverUrl: d.externalCoverUrl !== undefined ? d.externalCoverUrl : (d.coverUrl || null),
          localCoverPath: d.localCoverPath !== undefined ? d.localCoverPath : null,
          localizationFailed: d.localizationFailed !== undefined ? d.localizationFailed : false,
          description: d.description || '',
          createdAt: d.createdAt || new Date().toISOString(),
          updatedAt: d.updatedAt || new Date().toISOString(),
        };
      }
    } catch {}
  }
  return null;
}

// Create new board game
export async function addGame(data: {
  id?: string;
  title: string;
  minPlayers?: number;
  maxPlayers?: number;
  playingTime?: number;
  coverUrl?: string;
  externalCoverUrl?: string | null;
  localCoverPath?: string | null;
  description?: string;
}): Promise<Game> {
  const now = new Date().toISOString();
  const id = data.id || `game_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

  const minP = data.minPlayers !== undefined && !isNaN(Number(data.minPlayers)) ? Number(data.minPlayers) : 1;
  const maxP = data.maxPlayers !== undefined && !isNaN(Number(data.maxPlayers)) ? Math.max(minP, Number(data.maxPlayers)) : Math.max(minP, 4);
  const time = data.playingTime !== undefined && !isNaN(Number(data.playingTime)) && Number(data.playingTime) > 0 ? Math.round(Number(data.playingTime)) : 30;
  const initialCover = data.coverUrl?.trim() || data.externalCoverUrl?.trim() || '';

  const newGame: Game = {
    id,
    title: data.title.trim(),
    minPlayers: minP,
    maxPlayers: maxP,
    playingTime: time,
    coverUrl: initialCover,
    externalCoverUrl: initialCover || null,
    localCoverPath: data.localCoverPath || null,
    localizationFailed: false,
    description: data.description?.trim() || '',
    createdAt: now,
    updatedAt: now,
  };

  gamesCache.unshift(newGame);
  saveGamesToDisk(gamesCache);

  try {
    await persistGameToFirestore(newGame);
  } catch (err) {
    console.error(`[Firestore] Failed to persist new game ${newGame.id}:`, err);
  }

  return newGame;
}

// Update existing board game (cache-first, no full collection scan)
export async function updateGame(
  id: string,
  updates: Partial<Omit<Game, 'id' | 'createdAt'>>
): Promise<Game | null> {
  const existing = await getGameById(id);
  if (!existing) return null;
  const index = gamesCache.findIndex((g) => g.id === id);

  const minP =
    updates.minPlayers !== undefined && !isNaN(Number(updates.minPlayers))
      ? Number(updates.minPlayers)
      : existing.minPlayers;
  const maxP =
    updates.maxPlayers !== undefined && !isNaN(Number(updates.maxPlayers))
      ? Math.max(minP, Number(updates.maxPlayers))
      : Math.max(minP, existing.maxPlayers);
  const time =
    updates.playingTime !== undefined && !isNaN(Number(updates.playingTime)) && Number(updates.playingTime) > 0
      ? Math.round(Number(updates.playingTime))
      : existing.playingTime;

  const newCover = updates.coverUrl !== undefined ? updates.coverUrl.trim() : existing.coverUrl;
  const isCoverChanged = updates.coverUrl !== undefined && updates.coverUrl.trim() !== (existing.coverUrl || '');

  const updated: Game = {
    id: existing.id,
    title: updates.title !== undefined ? updates.title.trim() : existing.title,
    minPlayers: minP,
    maxPlayers: maxP,
    playingTime: time,
    coverUrl: newCover,
    externalCoverUrl: isCoverChanged
      ? (newCover || null)
      : (updates.externalCoverUrl !== undefined ? updates.externalCoverUrl : existing.externalCoverUrl || existing.coverUrl || null),
    localCoverPath: isCoverChanged
      ? null
      : (updates.localCoverPath !== undefined ? updates.localCoverPath : existing.localCoverPath || null),
    localizationFailed: isCoverChanged
      ? false
      : (updates.localizationFailed !== undefined ? updates.localizationFailed : existing.localizationFailed || false),
    description: updates.description !== undefined ? updates.description.trim() : existing.description,
    createdAt: existing.createdAt,
    updatedAt: new Date().toISOString(),
  };

  if (index !== -1) {
    gamesCache[index] = updated;
  } else {
    gamesCache.push(updated);
  }
  saveGamesToDisk(gamesCache);

  try {
    await persistGameToFirestore(updated);
  } catch (err) {
    console.error(`[Firestore] Failed to persist updated game ${updated.id}:`, err);
  }

  return updated;
}

// Delete board game (cache-first, no full collection scan)
export async function deleteGame(id: string): Promise<boolean> {
  if (gamesCache.length === 0) {
    loadGamesFromDisk();
  }
  const index = gamesCache.findIndex((g) => g.id === id);
  if (index === -1) return false;

  gamesCache.splice(index, 1);
  saveGamesToDisk(gamesCache);

  try {
    await deleteGameFromFirestore(id);
  } catch (err) {
    console.error(`[Firestore] Failed to delete game ${id}:`, err);
  }

  return true;
}

// Automated lookup of box art, player count, duration, and overview
export async function lookupBoardGameCoverAndInfo(
  title: string
): Promise<{
  coverUrl?: string;
  minPlayers?: number;
  maxPlayers?: number;
  playingTime?: number;
  description?: string;
} | null> {
  const cleanTitle = title.trim();
  if (!cleanTitle) return null;

  const trySummary = async (slug: string) => {
    try {
      const directRes = await fetch(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(slug)}`,
        { headers: { 'User-Agent': 'HomeLibraryApp/1.0 (BoardGameGeek Search Proxy)' } }
      );

      if (directRes.ok) {
        const data: any = await directRes.json();
        const desc = data.extract || '';
        if (desc.includes('may refer to:') || desc.includes('most commonly refers to:')) {
          return null;
        }

        const coverUrl = data.originalimage?.source || data.thumbnail?.source;

        let minPlayers: number | undefined;
        let maxPlayers: number | undefined;
        let playingTime: number | undefined;

        const playerMatch = desc.match(/(\d+)\s*(?:to|–|-)\s*(\d+)\s*players/i);
        if (playerMatch) {
          minPlayers = parseInt(playerMatch[1], 10);
          maxPlayers = parseInt(playerMatch[2], 10);
        }

        const timeMatch = desc.match(/(\d+)(?:\s*(?:to|–|-)\s*(\d+))?\s*(?:min|minute)/i);
        if (timeMatch) {
          playingTime = parseInt(timeMatch[2] || timeMatch[1], 10);
        }

        if (coverUrl || desc) {
          return {
            coverUrl,
            minPlayers,
            maxPlayers,
            playingTime,
            description: desc,
          };
        }
      }
    } catch {
      // ignore
    }
    return null;
  };

  const formatted = cleanTitle.replace(/\s+/g, '_');

  // 1. Try formatted_(board_game)
  const bgResult = await trySummary(`${formatted}_(board_game)`);
  if (bgResult && bgResult.coverUrl) return bgResult;

  // 2. Try formatted_(game)
  const gResult = await trySummary(`${formatted}_(game)`);
  if (gResult && gResult.coverUrl) return gResult;

  // 3. Try direct name
  const dResult = await trySummary(formatted);
  if (dResult && dResult.coverUrl) return dResult;

  // 2. Try Wikipedia generator search for "<title> board game"
  try {
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrsearch=${encodeURIComponent(
      cleanTitle + ' board game'
    )}&gsrlimit=3&prop=pageimages|extracts&piprop=original|thumbnail&pithumbsize=600&exintro=1&explaintext=1`;

    const searchRes = await fetch(searchUrl, {
      headers: { 'User-Agent': 'HomeLibraryApp/1.0 (BoardGameGeek Search Proxy)' },
    });

    if (searchRes.ok) {
      const sData: any = await searchRes.json();
      const pages = sData.query?.pages;
      if (pages) {
        const firstKey = Object.keys(pages)[0];
        const page = pages[firstKey];
        if (page) {
          const coverUrl = page.original?.source || page.thumbnail?.source;
          const desc = page.extract || '';

          let minPlayers: number | undefined;
          let maxPlayers: number | undefined;
          let playingTime: number | undefined;

          const playerMatch = desc.match(/(\d+)\s*(?:to|–|-)\s*(\d+)\s*players/i);
          if (playerMatch) {
            minPlayers = parseInt(playerMatch[1], 10);
            maxPlayers = parseInt(playerMatch[2], 10);
          }

          const timeMatch = desc.match(/(\d+)(?:\s*(?:to|–|-)\s*(\d+))?\s*(?:min|minute)/i);
          if (timeMatch) {
            playingTime = parseInt(timeMatch[2] || timeMatch[1], 10);
          }

          return {
            coverUrl,
            minPlayers,
            maxPlayers,
            playingTime,
            description: desc,
          };
        }
      }
    }
  } catch (err) {
    console.warn('[Games Lookup] Search generator failed:', err);
  }

  return null;
}

// Export Board Game Collection as CSV
export async function exportGamesCsv(): Promise<{ csv: string; count: number }> {
  const list = await getAllGames();

  const headers = [
    'Title',
    'Min Players',
    'Max Players',
    'Average Playing Time (Min)',
    'Cover URL',
    'Description',
    'ID',
    'Created At',
    'Updated At',
  ];

  const rows = list.map((g) => [
    g.title,
    g.minPlayers,
    g.maxPlayers,
    g.playingTime,
    g.coverUrl || '',
    g.description || '',
    g.id,
    g.createdAt,
    g.updatedAt,
  ]);

  const csvContent =
    '\uFEFF' +
    [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((row) => row.map(escapeCsvCell).join(',')),
    ].join('\r\n');

  return {
    csv: csvContent,
    count: list.length,
  };
}
