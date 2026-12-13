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
import { escapeCsvCell, isSafeMediaId, resolveConfinedPath } from './security';
import { createAsyncJsonWriter } from './asyncFileStore';

export interface Vinyl {
  id: string;
  artist: string;
  title: string;
  price?: number | null;
  coverUrl?: string;
  externalCoverUrl?: string | null;
  localCoverPath?: string | null;
  localizationFailed?: boolean;
  dateAdded: string; // ISO date string (YYYY-MM-DD or full ISO)
  createdAt: string;
  updatedAt: string;
}

const DATA_DIR = path.join(process.cwd(), 'data');
const DATA_VINYLS_FILE = path.join(DATA_DIR, 'vinyls.json');
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const vinylsWriter = createAsyncJsonWriter(DATA_VINYLS_FILE);

// 55 Initial Vinyl Records from Vinyl.csv
export const SEED_VINYL_DATA: Array<{ artist: string; title: string; price: number | null }> = [
  { artist: "3 Doors Down", title: "The Greatest Hits", price: 30.49 },
  { artist: "30 Seconds To Mars", title: "This is War", price: 30.49 },
  { artist: "Владимир Высоцкий", title: "Охота на волков", price: 45.69 },
  { artist: "Владимир Высоцкий", title: "Von der Erde", price: 16.00 },
  { artist: "Владимир Высоцкий", title: "Болгария", price: 15.00 },
  { artist: "Владимир Высоцкий", title: "Робин Гуд", price: 121.16 },
  { artist: "Amy Winehouse", title: "Back to black", price: 39.99 },
  { artist: "Architects", title: "The sky, the earth & all between", price: 26.99 },
  { artist: "Arctic Monkeys", title: "AM", price: 19.59 },
  { artist: "Avril Lavigne", title: "Greatest hits", price: 37.99 },
  { artist: "Bad Omens", title: "Concrete Jungle", price: 31.99 },
  { artist: "Billie Eilish", title: "When we all fall asleep, where do we go?", price: 29.99 },
  { artist: "Billie Eilish", title: "Don't smile at me", price: 23.99 },
  { artist: "Bon Jovi", title: "Greatest hits", price: 35.99 },
  { artist: "Dead By Sunrise", title: "Out Of Ashes", price: 49.49 },
  { artist: "Dead Sara", title: "Ain't it tragic", price: 35.49 },
  { artist: "Dua Lipa", title: "Future Nostalgia - The Moonlight Edition", price: 29.49 },
  { artist: "Eminem", title: "Curtain call 1", price: 37.98 },
  { artist: "Evanescence", title: "Fallen", price: 29.99 },
  { artist: "Foo Fighters", title: "But Here We Are", price: 19.00 },
  { artist: "Green Day", title: "American idiot", price: null },
  { artist: "Green Day", title: "Saviors", price: 18.59 },
  { artist: "Halsey", title: "The great impersonator", price: 29.99 },
  { artist: "Hurts", title: "Faith", price: 20.00 },
  { artist: "Imagine Dragons", title: "Mercury. Act I", price: 20.00 },
  { artist: "Imagine Dragons", title: "Night Visions", price: 23.99 },
  { artist: "Leap", title: "Entropy", price: 34.34 },
  { artist: "Limp Bizkit", title: "Chocolate Starfish And The Hot Dog Flavored Water", price: 43.49 },
  { artist: "Linkin Park", title: "Meteora", price: 31.99 },
  { artist: "Linkin Park", title: "From Zero (Deluxe edition)", price: 38.99 },
  { artist: "Linkin Park", title: "Hybrid theory", price: 19.99 },
  { artist: "Linkin Park", title: "Minutes to midnight", price: 25.99 },
  { artist: "Linkin Park", title: "Living Things", price: 26.99 },
  { artist: "Måneskin", title: "Teatro d'ira. Vol. 1", price: 27.99 },
  { artist: "Måneskin", title: "Il ballo della vita", price: 22.39 },
  { artist: "Måneskin", title: "Rush", price: 23.50 },
  { artist: "Mike Shinoda", title: "Post Traumatic", price: 30.49 },
  { artist: "Muse", title: "Black holes and revelations", price: 19.79 },
  { artist: "NF", title: "Clouds", price: 27.99 },
  { artist: "Nickelback", title: "The Best of Nickelback Vol. 1", price: 46.99 },
  { artist: "Nirvana", title: "Best", price: 27.99 },
  { artist: "OneRepublic", title: "The collection", price: 24.99 },
  { artist: "Papa Roach", title: "The best of", price: 31.99 },
  { artist: "Papa Roach", title: "Ego Trip", price: 15.90 },
  { artist: "System of a Down", title: "Toxicity", price: 22.39 },
  { artist: "Twenty One Pilots", title: "Trench", price: 26.99 },
  { artist: "Twenty One Pilots", title: "Breach", price: 28.99 },
  { artist: "Various Artists", title: "Arcane League Of Legends Season 2", price: 42.00 },
  { artist: "Various Artists", title: "Arcane Season 1", price: 32.99 },
  { artist: "Various Artists", title: "Birds of prey", price: 27.99 },
  { artist: "Various Artists", title: "Best of Italo hits", price: 14.99 },
  { artist: "Within Temptation", title: "The Unforgiving", price: 31.99 },
  { artist: "Within Temptation", title: "The Heart Of Everything", price: 40.99 },
  { artist: "Within Temptation", title: "Bleed Out", price: 17.99 },
  { artist: "Yungblud", title: "Idols", price: 25.49 },
];

let vinylsCache: Vinyl[] = [];
let vinylsCacheVersion = 1;
let lastVinylsSyncAt = 0;
let inFlightVinylsSync: Promise<Vinyl[]> | null = null;

export function getVinylsVersion(): number {
  return vinylsCacheVersion;
}

// Clean object for Firestore (removes undefined properties)
function cleanVinylForFirestore(vinyl: Vinyl): Record<string, any> {
  const cleaned: Record<string, any> = {};
  for (const [key, value] of Object.entries(vinyl)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

export function loadVinylsFromDisk(): Vinyl[] {
  try {
    if (fs.existsSync(DATA_VINYLS_FILE)) {
      const raw = fs.readFileSync(DATA_VINYLS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        vinylsCache = parsed;
        return vinylsCache;
      }
    }
  } catch (err) {
    console.error('Error reading vinyls.json:', err);
  }
  return vinylsCache;
}

// Preload local vinyl cache on module initialization so it is never empty if disk data exists
loadVinylsFromDisk();

export function saveVinylsToDisk(): void {
  vinylsCacheVersion++;
  vinylsWriter.schedule(vinylsCache);
}

// Multi-strategy high-resolution Album Cover finder
export async function findAlbumCover(artist: string, title: string): Promise<string | null> {
  const cleanArtist = (artist || '').trim();
  const cleanTitle = (title || '').trim();
  if (!cleanTitle && !cleanArtist) return null;

  // Search variations for iTunes
  const queries = [
    `${cleanArtist} ${cleanTitle}`.trim(),
    // Normalized without diacritics
    `${cleanArtist.normalize('NFD').replace(/[\u0300-\u036f]/g, '')} ${cleanTitle}`.trim(),
    cleanTitle,
  ];

  // 1. Try iTunes Search API (fast, high-res 600x600, no rate-limit issues)
  for (const q of queries) {
    try {
      const itunesUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=album&limit=4`;
      const res = await fetch(itunesUrl, {
        headers: { 'User-Agent': 'HomeLibraryVinyl/1.0' },
        signal: AbortSignal.timeout(3500),
      });
      if (res.ok) {
        const data = (await res.json()) as any;
        if (data.results && data.results.length > 0) {
          const match = data.results[0];
          if (match.artworkUrl100) {
            // Replace 100x100bb with high-res 600x600bb
            const highRes = match.artworkUrl100.replace('100x100bb.jpg', '600x600bb.jpg');
            return highRes;
          }
        }
      }
    } catch {
      // Continue to next query
    }
  }

  // 2. Try MusicBrainz / CoverArtArchive
  try {
    const mbUrl = `https://musicbrainz.org/ws/2/release/?query=release:${encodeURIComponent(cleanTitle)}%20AND%20artist:${encodeURIComponent(cleanArtist)}&fmt=json&limit=3`;
    const mbRes = await fetch(mbUrl, {
      headers: { 'User-Agent': 'HomeLibraryVinyl/1.0 (info@homelibrary.app)' },
      signal: AbortSignal.timeout(3000),
    });
    if (mbRes.ok) {
      const mbData = (await mbRes.json()) as any;
      const releases = mbData.releases || [];
      for (const rel of releases) {
        if (rel.id) {
          const caaUrl = `https://coverartarchive.org/release/${rel.id}/front-500`;
          try {
            const caaRes = await fetch(caaUrl, { method: 'HEAD', signal: AbortSignal.timeout(2000) });
            if (caaRes.ok) {
              return caaUrl;
            }
          } catch {}
        }
      }
    }
  } catch {}

  // 3. Try Wikipedia search for album art (especially useful for Russian/Soviet records)
  try {
    const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(cleanTitle)}%20(album)&prop=pageimages&pithumbsize=600&format=json`;
    const wRes = await fetch(wikiUrl, { signal: AbortSignal.timeout(2500) });
    if (wRes.ok) {
      const wData = (await wRes.json()) as any;
      const page = Object.values(wData.query?.pages || {})[0] as any;
      if (page?.thumbnail?.source) {
        return page.thumbnail.source;
      }
    }
  } catch {}

  return null;
}

// Persist single vinyl to Firestore
export async function persistVinylToFirestore(vinyl: Vinyl): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;
  try {
    const ref = doc(db, 'vinyls', vinyl.id);
    await setDoc(ref, cleanVinylForFirestore(vinyl));
    console.log(`[Firestore] Persisted vinyl "${vinyl.title}" (${vinyl.artist}) to cloud DB.`);
  } catch (err) {
    console.error(`[Firestore] Error persisting vinyl ${vinyl.id}:`, err);
    throw err;
  }
}

// Delete single vinyl from Firestore
export async function deleteVinylFromFirestore(vinylId: string): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;
  try {
    const ref = doc(db, 'vinyls', vinylId);
    await deleteDoc(ref);
    console.log(`[Firestore] Deleted vinyl ${vinylId} from cloud DB.`);
  } catch (err) {
    console.error(`[Firestore] Error deleting vinyl ${vinylId}:`, err);
  }
}

// Deduplicate vinyl records that were accidentally re-seeded with a new random suffix
// Pattern of seeded IDs: vinyl_<1..55>_<5chars> (whereas user-added IDs use Date.now() >= 13 digits)
function deduplicateVinylRecords(records: Vinyl[]): { unique: Vinyl[]; duplicateIds: string[] } {
  const bySeedKey = new Map<string, Vinyl>();
  const uniqueList: Vinyl[] = [];
  const duplicateIds: string[] = [];

  // Sort by createdAt ascending so original records always win over later re-seeds
  const sortedByCreation = [...records].sort((a, b) =>
    (a.createdAt || '').localeCompare(b.createdAt || '')
  );

  for (const item of sortedByCreation) {
    const seedMatch = item.id.match(/^vinyl_(\d{1,3})_[a-z0-9]+$/);
    const key = seedMatch
      ? `seed_${seedMatch[1]}`
      : `artist_title_${(item.artist || '').trim().toLowerCase()}::${(item.title || '').trim().toLowerCase()}`;

    if (bySeedKey.has(key)) {
      duplicateIds.push(item.id);
    } else {
      bySeedKey.set(key, item);
      uniqueList.push(item);
    }
  }

  return { unique: uniqueList, duplicateIds };
}

// Seed the 55 initial vinyl records if both Firestore and local disk are empty
export async function syncVinylsWithFirestore(): Promise<Vinyl[]> {
  const localDiskVinyls = loadVinylsFromDisk();
  const db = getFirestoreDb();
  if (!db) {
    return localDiskVinyls;
  }

  try {
    const vinylsCol = collection(db, 'vinyls');
    const snapshot = await getDocs(vinylsCol);

    if (!snapshot.empty) {
      const remoteVinyls: Vinyl[] = [];
      snapshot.forEach((snap) => {
        remoteVinyls.push(snap.data() as Vinyl);
      });

      const { unique, duplicateIds } = deduplicateVinylRecords(remoteVinyls);

      if (duplicateIds.length > 0) {
        console.log(`[Firestore] Removing ${duplicateIds.length} duplicate seeded vinyl records...`);
        const BATCH_SIZE = 400;
        for (let i = 0; i < duplicateIds.length; i += BATCH_SIZE) {
          const chunk = duplicateIds.slice(i, i + BATCH_SIZE);
          const batch = writeBatch(db);
          for (const dupId of chunk) {
            batch.delete(doc(db, 'vinyls', dupId));
            // Also clean up orphan local WebP cover if it exists
            if (isSafeMediaId(dupId)) {
              const dupMediaPath = resolveConfinedPath(
                path.join(process.cwd(), 'public', 'media', 'vinyls'),
                `${dupId}.webp`
              );
              if (dupMediaPath && fs.existsSync(dupMediaPath)) {
                try {
                  fs.unlinkSync(dupMediaPath);
                } catch {}
              }
            }
          }
          await batch.commit();
        }
      }

      // Sort primarily by Artist (Russian locale aware)
      unique.sort((a, b) =>
        (a.artist || '').localeCompare(b.artist || '', 'ru', { sensitivity: 'base' })
      );
      vinylsCache = unique;
      lastVinylsSyncAt = Date.now();
      saveVinylsToDisk();
      console.log(`[Firestore] Loaded ${vinylsCache.length} vinyl records directly from Cloud Firestore.`);

      // Check if any vinyl is missing a coverUrl and populate in background
      fillMissingCoversInBackground();

      return vinylsCache;
    } else {
      // Firestore is empty: first check if we already have valid records on local disk
      const { unique: diskUnique } = deduplicateVinylRecords(localDiskVinyls);
      const recordsToSeed: Vinyl[] =
        diskUnique.length > 0
          ? diskUnique
          : SEED_VINYL_DATA.map((item, idx) => ({
              // Deterministic seed ID so repeat seeding can never create duplicate documents
              id: `vinyl_seed_${idx + 1}`,
              artist: item.artist.trim(),
              title: item.title.trim(),
              price: item.price,
              coverUrl: '',
              dateAdded: new Date(Date.now() - (SEED_VINYL_DATA.length - idx) * 86400000)
                .toISOString()
                .split('T')[0],
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            }));

      console.log(`[Firestore] Vinyl collection is empty. Seeding ${recordsToSeed.length} records into Cloud Firestore...`);

      // Commit to Firestore in batches
      const BATCH_SIZE = 400;
      for (let i = 0; i < recordsToSeed.length; i += BATCH_SIZE) {
        const chunk = recordsToSeed.slice(i, i + BATCH_SIZE);
        const batch = writeBatch(db);
        for (const v of chunk) {
          batch.set(doc(db, 'vinyls', v.id), cleanVinylForFirestore(v));
        }
        await batch.commit();
      }

      vinylsCache = recordsToSeed;
      lastVinylsSyncAt = Date.now();
      saveVinylsToDisk();
      console.log(`[Firestore] Successfully seeded ${recordsToSeed.length} vinyl records into Cloud Firestore!`);

      // Fill covers in background
      fillMissingCoversInBackground();

      return vinylsCache;
    }
  } catch (err) {
    console.error('[Firestore] Error syncing vinyls with Cloud Firestore:', err);
    return localDiskVinyls;
  }
}

// Background cover fetcher for newly seeded records
let isCoverFetching = false;
async function fillMissingCoversInBackground() {
  if (isCoverFetching) return;
  isCoverFetching = true;

  try {
    for (const vinyl of vinylsCache) {
      if (!vinyl.coverUrl) {
        try {
          const cover = await findAlbumCover(vinyl.artist, vinyl.title);
          if (cover) {
            vinyl.coverUrl = cover;
            vinyl.updatedAt = new Date().toISOString();
            saveVinylsToDisk();
            await persistVinylToFirestore(vinyl).catch(() => {});
          }
        } catch {}
        // Sleep 150ms between requests to be gentle to APIs
        await new Promise((r) => setTimeout(r, 150));
      }
    }
  } finally {
    isCoverFetching = false;
  }
}

// Get all vinyls (cache-first with 5-minute Firestore TTL refresh)
export async function getAllVinyls(forceRefresh = false): Promise<Vinyl[]> {
  const isFresh = lastVinylsSyncAt > 0 && Date.now() - lastVinylsSyncAt < CACHE_TTL_MS;
  if (!forceRefresh && isFresh) {
    return vinylsCache;
  }

  const db = getFirestoreDb();
  if (!db) {
    return vinylsCache;
  }

  if (inFlightVinylsSync) {
    return inFlightVinylsSync;
  }

  inFlightVinylsSync = (async () => {
    try {
      const snap = await getDocs(collection(db, 'vinyls'));
      if (!snap.empty) {
        const list: Vinyl[] = [];
        snap.forEach((docSnap) => {
          list.push(docSnap.data() as Vinyl);
        });
        const { unique } = deduplicateVinylRecords(list);
        unique.sort((a, b) =>
          (a.artist || '').localeCompare(b.artist || '', 'ru', { sensitivity: 'base' })
        );
        vinylsCache = unique;
        lastVinylsSyncAt = Date.now();
        saveVinylsToDisk();
        return vinylsCache;
      }
      lastVinylsSyncAt = Date.now();
    } catch (err) {
      console.warn('[Firestore] Error refreshing vinyls cache, serving in-memory cache:', err);
    } finally {
      inFlightVinylsSync = null;
    }
    return vinylsCache;
  })();

  return inFlightVinylsSync;
}

// Get single vinyl (cache-first, single-doc Firestore fallback only on miss)
export async function getVinylById(id: string): Promise<Vinyl | null> {
  const cached = vinylsCache.find((v) => v.id === id);
  if (cached) return cached;

  const db = getFirestoreDb();
  if (db) {
    try {
      const docSnap = await getDoc(doc(db, 'vinyls', id));
      if (docSnap.exists()) {
        return docSnap.data() as Vinyl;
      }
    } catch {}
  }
  return null;
}

// Add Vinyl
export async function addVinyl(data: {
  id?: string;
  artist: string;
  title: string;
  price?: number | null;
  coverUrl?: string;
  externalCoverUrl?: string | null;
  localCoverPath?: string | null;
  dateAdded?: string;
}): Promise<Vinyl> {
  const today = new Date().toISOString().split('T')[0];
  const initialCover = data.coverUrl?.trim() || data.externalCoverUrl?.trim() || '';

  const newVinyl: Vinyl = {
    id: data.id || 'vinyl_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
    artist: data.artist.trim(),
    title: data.title.trim(),
    price: data.price !== undefined && data.price !== null ? Number(data.price) : null,
    coverUrl: initialCover,
    externalCoverUrl: initialCover || null,
    localCoverPath: data.localCoverPath || null,
    localizationFailed: false,
    dateAdded: data.dateAdded || today,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  // If no cover supplied, try searching
  if (!newVinyl.coverUrl) {
    const foundCover = await findAlbumCover(newVinyl.artist, newVinyl.title);
    if (foundCover) {
      newVinyl.coverUrl = foundCover;
      newVinyl.externalCoverUrl = foundCover;
    }
  }

  vinylsCache.unshift(newVinyl);
  saveVinylsToDisk();
  await persistVinylToFirestore(newVinyl);

  return newVinyl;
}

// Update Vinyl
export async function updateVinyl(
  id: string,
  updates: Partial<Pick<Vinyl, 'artist' | 'title' | 'price' | 'coverUrl' | 'externalCoverUrl' | 'localCoverPath' | 'localizationFailed' | 'dateAdded'>>
): Promise<Vinyl | null> {
  const index = vinylsCache.findIndex((v) => v.id === id);
  const current = await getVinylById(id);
  if (!current) return null;

  const newCoverUrl = updates.coverUrl !== undefined ? updates.coverUrl.trim() : current.coverUrl;
  const isCoverChanged = updates.coverUrl !== undefined && updates.coverUrl.trim() !== (current.coverUrl || '');

  const updated: Vinyl = {
    ...current,
    ...updates,
    artist: updates.artist !== undefined ? updates.artist.trim() : current.artist,
    title: updates.title !== undefined ? updates.title.trim() : current.title,
    price: updates.price !== undefined ? (updates.price === null ? null : Number(updates.price)) : current.price,
    coverUrl: newCoverUrl,
    externalCoverUrl: isCoverChanged
      ? (newCoverUrl || null)
      : (updates.externalCoverUrl !== undefined ? updates.externalCoverUrl : current.externalCoverUrl || current.coverUrl || null),
    localCoverPath: isCoverChanged
      ? null
      : (updates.localCoverPath !== undefined ? updates.localCoverPath : current.localCoverPath || null),
    localizationFailed: isCoverChanged
      ? false
      : (updates.localizationFailed !== undefined ? updates.localizationFailed : current.localizationFailed || false),
    dateAdded: updates.dateAdded || current.dateAdded,
    updatedAt: new Date().toISOString(),
  };

  if (index !== -1) {
    vinylsCache[index] = updated;
  } else {
    vinylsCache.push(updated);
  }
  saveVinylsToDisk();
  await persistVinylToFirestore(updated);

  return updated;
}

// Delete Vinyl
export async function deleteVinyl(id: string): Promise<boolean> {
  vinylsCache = vinylsCache.filter((v) => v.id !== id);
  saveVinylsToDisk();
  await deleteVinylFromFirestore(id);
  return true;
}

// Export CSV string
export async function exportVinylsCsv(): Promise<{ csv: string; count: number; totalSpent: number }> {
  const vinyls = await getAllVinyls();

  // Sort primarily by Artist, then Title
  vinyls.sort((a, b) => {
    const aComp = (a.artist || '').localeCompare(b.artist || '', 'ru', { sensitivity: 'base' });
    if (aComp !== 0) return aComp;
    return (a.title || '').localeCompare(b.title || '', 'ru', { sensitivity: 'base' });
  });

  const headers = ['Artist', 'Album Title', 'Price', 'Date Added', 'Cover URL', 'ID', 'Created At'];
  const rows = vinyls.map((v) => [
    v.artist || '',
    v.title || '',
    v.price !== null && v.price !== undefined ? v.price.toFixed(2) : '',
    v.dateAdded || '',
    v.coverUrl || '',
    v.id || '',
    v.createdAt || '',
  ]);

  const totalSpent = vinyls.reduce((sum, v) => sum + (Number(v.price) || 0), 0);

  const csv =
    '\uFEFF' +
    [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((row) => row.map(escapeCsvCell).join(',')),
      `"Total Collection Value",,"${totalSpent.toFixed(2)}",,,,`,
    ].join('\r\n');

  return { csv, count: vinyls.length, totalSpent };
}
