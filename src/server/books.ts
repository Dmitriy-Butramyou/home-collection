import fs from 'fs';
import path from 'path';
import type { Express, Request, Response } from 'express';
import {
  getFirestoreDb,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  collection,
  getDocs,
} from '../lib/firebaseServer';
import { createAsyncJsonWriter } from '../lib/asyncFileStore';
import { saveInlineImageUpload, type MediaCollectionName } from '../lib/mediaOptimizationService';
import { isSafeCoverUrl, escapeCsvCell } from '../lib/security';
import {
  requireAuth,
  requireAdmin,
  enforceLookupRateLimit,
  type AuthenticatedRequest,
} from './auth';

export interface Book {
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

const DATA_DIR = path.join(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'library.json');
const booksWriter = createAsyncJsonWriter(DATA_FILE);
const BOOKS_CACHE_TTL_MS = 5 * 60 * 1000;
const VALID_READING_STATUSES = new Set(['Not Read', 'Reading Now', 'Finished']);

let booksCache: Book[] = [];
let booksCacheVersion = 1;
let lastBooksSyncAt = 0;
let inFlightBooksSync: Promise<Book[]> | null = null;

export function getTodayString(): string {
  return new Date().toISOString().split('T')[0];
}

export function getBooksCache(): Book[] {
  return booksCache;
}

export function getBooksVersion(): number {
  return booksCacheVersion;
}

export function normalizeBook(b: Record<string, any>): Book {
  return {
    ...(b as Book),
    externalCoverUrl: b.externalCoverUrl !== undefined ? b.externalCoverUrl : (b.coverUrl || null),
    localCoverPath: b.localCoverPath !== undefined ? b.localCoverPath : null,
    localizationFailed: b.localizationFailed !== undefined ? b.localizationFailed : false,
  };
}

export function sanitizeBookForRole(book: Book, role?: string): Partial<Book> {
  if (role === 'guest') {
    const copy: Record<string, unknown> = { ...book };
    delete copy.dimaStatus;
    delete copy.mashaStatus;
    delete copy.dimaDateFinished;
    delete copy.mashaDateFinished;
    delete copy.dateFinishedDima;
    delete copy.dateFinishedMasha;
    return copy as Partial<Book>;
  }
  return book;
}

export function loadBooks(): Book[] {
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

export function saveBooks(): void {
  booksCacheVersion++;
  booksWriter.schedule(booksCache);
}

function cleanBookForFirestore(book: Book): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(book)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

export async function persistBookToFirestore(book: Book): Promise<void> {
  const db = getFirestoreDb();
  if (!db) {
    console.warn(`[Firestore] Cannot persist book ${book.id}: database not initialized.`);
    return;
  }
  try {
    const bookRef = doc(db, 'books', book.id);
    await setDoc(bookRef, cleanBookForFirestore(book));
    console.log(`[Firestore] Successfully persisted book "${book.title}" (${book.id}) to cloud Firestore.`);
  } catch (err) {
    console.error(`[Firestore] Failed saving book ${book.id} to cloud:`, err);
    throw err;
  }
}

export async function deleteBookFromFirestore(bookId: string): Promise<void> {
  const db = getFirestoreDb();
  if (!db) return;
  try {
    await deleteDoc(doc(db, 'books', bookId));
  } catch (err) {
    console.error(`[Firestore] Failed deleting book ${bookId} from cloud:`, err);
  }
}

export async function updateBookDocument(bookId: string, updatedFields: Partial<Book>): Promise<void> {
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

export async function syncBooksWithFirestore(): Promise<Book[]> {
  const db = getFirestoreDb();
  if (!db) return booksCache;

  if (inFlightBooksSync) {
    return inFlightBooksSync;
  }

  inFlightBooksSync = (async () => {
    try {
      const snapshot = await getDocs(collection(db, 'books'));
      if (!snapshot.empty) {
        const remoteBooks: Book[] = [];
        snapshot.forEach((docSnap) => {
          remoteBooks.push(normalizeBook(docSnap.data()));
        });
        remoteBooks.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
        booksCache = remoteBooks;
        lastBooksSyncAt = Date.now();
        saveBooks();
        console.log(`[Firestore] Successfully loaded ${booksCache.length} books directly from Cloud Firestore.`);
      } else {
        lastBooksSyncAt = Date.now();
        console.log('[Firestore] Database collection "books" is ready.');
      }
    } catch (err) {
      console.error('[Firestore] Error syncing books with Cloud Firestore:', err);
    } finally {
      inFlightBooksSync = null;
    }
    return booksCache;
  })();

  return inFlightBooksSync;
}

export async function getAllBooks(forceRefresh = false): Promise<Book[]> {
  const isFresh = lastBooksSyncAt > 0 && Date.now() - lastBooksSyncAt < BOOKS_CACHE_TTL_MS;
  if (!forceRefresh && isFresh) {
    return booksCache;
  }
  const db = getFirestoreDb();
  if (!db) {
    return booksCache;
  }
  return syncBooksWithFirestore();
}

// ================= BOOK COVER SCRAPERS =================

async function findFantlabCover(title: string, author: string): Promise<string | null> {
  const cleanTitle = title.trim();
  const cleanAuthor = author.trim();
  if (!cleanTitle) return null;

  const queries = [`${cleanTitle} ${cleanAuthor}`.trim(), cleanTitle];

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

      for (const m of matches.slice(0, 6)) {
        const picId = m.pic_edition_id || m.pic_edition_id_auto;
        if (picId && Number(picId) > 0) {
          return `https://fantlab.ru/images/editions/big/${picId}`;
        }
      }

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
            const cleanPath = String(imgPath).split('?')[0];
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

        if (
          page.thumbnail?.source &&
          !/icon|flag|symbol|wikimedia/i.test(page.thumbnail.source)
        ) {
          return page.thumbnail.source;
        }

        const images = page.images || [];
        for (const img of images) {
          const imgTitle = String(img.title || '');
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

export async function tryFetchCover(title: string, author: string, isbn?: string): Promise<string | null> {
  const cleanTitle = (title || '').trim();
  const cleanAuthor = (author || '').trim();
  const isCyrillic = /[\u0400-\u04FF]/.test(cleanTitle) || /[\u0400-\u04FF]/.test(cleanAuthor);

  if (isCyrillic && cleanTitle) {
    try {
      const flCover = await findFantlabCover(cleanTitle, cleanAuthor);
      if (flCover) return flCover;
    } catch {}
    try {
      const ruWikiCover = await findWikipediaCover(cleanTitle, cleanAuthor);
      if (ruWikiCover) return ruWikiCover;
    } catch {}
  }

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
      } catch {}
    }
  }

  if (!isCyrillic && cleanTitle) {
    try {
      const wikiCover = await findWikipediaCover(cleanTitle, cleanAuthor);
      if (wikiCover) return wikiCover;
    } catch {}
  }

  try {
    const gQuery = `${cleanTitle} ${cleanAuthor}`.trim();
    if (gQuery) {
      const gUrl = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(gQuery)}&maxResults=4`;
      const gRes = await fetch(gUrl, { signal: AbortSignal.timeout(3000) });
      if (gRes.ok) {
        const gData = (await gRes.json()) as any;
        const itemWithImage = gData.items?.find(
          (it: any) => it.volumeInfo?.imageLinks?.thumbnail || it.volumeInfo?.imageLinks?.smallThumbnail
        );
        if (itemWithImage) {
          const imgUrl: string =
            itemWithImage.volumeInfo.imageLinks.thumbnail ||
            itemWithImage.volumeInfo.imageLinks.smallThumbnail;
          return imgUrl.replace('http://', 'https://');
        }
      }
    }
  } catch {}

  try {
    const query = `${cleanTitle} ${cleanAuthor}`.trim();
    if (query) {
      const olUrl = `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=4`;
      const olRes = await fetch(olUrl, {
        headers: { 'User-Agent': 'HomeLibraryApp/1.0' },
        signal: AbortSignal.timeout(4000),
      });
      if (olRes.ok) {
        const olData = (await olRes.json()) as any;
        const docWithCover = olData.docs?.find((d: any) => d.cover_i);
        if (docWithCover?.cover_i) {
          return `https://covers.openlibrary.org/b/id/${docWithCover.cover_i}-M.jpg`;
        }
      }
    }
  } catch {}

  return null;
}

// ================= BOOK ROUTES =================

export interface BookRouteDeps {
  triggerLocalizationIfOwner: (role: string | undefined, col: MediaCollectionName, item: unknown) => void;
  batchTriggerLocalizationIfOwner: (role: string | undefined, col: MediaCollectionName, items: unknown[], limit?: number) => void;
}

export function registerBookRoutes(app: Express, deps: BookRouteDeps): void {
  const { triggerLocalizationIfOwner, batchTriggerLocalizationIfOwner } = deps;

  // Export library CSV (Owner only, cache-first)
  app.get(['/api/books/export-csv', '/api/export-csv', '/api/export/csv'], requireAuth, requireAdmin, async (_req: Request, res: Response) => {
    try {
      const books = [...(await getAllBooks())];
      books.sort((a, b) => {
        const authorComp = (a.author || '').localeCompare(b.author || '', 'ru', { sensitivity: 'base' });
        if (authorComp !== 0) return authorComp;
        return (a.title || '').localeCompare(b.title || '', 'ru', { sensitivity: 'base' });
      });

      const headers = [
        'Author', 'Title', 'Language', 'Genre',
        'Dima Status', 'Dima Date Finished',
        'Masha Status', 'Masha Date Finished',
        'ISBN', 'Description', 'Notes', 'Cover URL', 'ID', 'Created At', 'Updated At',
      ];

      const rows = books.map((b) => [
        b.author || '', b.title || '', b.language || 'Russian', b.genre || '',
        b.dimaStatus || 'Not Read', b.dimaDateFinished || '',
        b.mashaStatus || 'Not Read', b.mashaDateFinished || '',
        b.isbn || '', b.description || '', b.notes || '',
        b.coverUrl || '', b.id || '', b.createdAt || '', b.updatedAt || '',
      ]);

      const csvContent =
        '\uFEFF' +
        [
          headers.map(escapeCsvCell).join(','),
          ...rows.map((row) => row.map(escapeCsvCell).join(',')),
        ].join('\r\n');

      const filename = `home_library_${getTodayString()}.csv`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('X-Books-Count', String(books.length));
      res.setHeader('X-Source', getFirestoreDb() ? 'firestore-cached' : 'cache');
      res.status(200).send(csvContent);
    } catch (err: any) {
      console.error('[Export CSV] Error generating CSV:', err);
      res.status(500).json({ error: 'Failed to export library to CSV: ' + err.message });
    }
  });

  // Get all books (cache-first with 5-minute TTL + ETag 304 support)
  app.get('/api/books', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const role = req.user?.role || 'member';
    const forceRefresh = req.query.refresh === '1';
    const books = await getAllBooks(forceRefresh);

    const etag = `W/"books-${role}-v${booksCacheVersion}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'private, no-cache');
    if (req.headers['if-none-match'] === etag) {
      return res.status(304).end();
    }

    batchTriggerLocalizationIfOwner(role, 'books', books);
    res.json(books.map((b) => sanitizeBookForRole(b, role)));
  });

  // Get single book (cache-first, single-doc Firestore fallback only on miss)
  app.get('/api/books/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const role = req.user?.role;
    let book: Book | undefined = booksCache.find((b) => b.id === req.params.id);
    if (!book) {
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
    }
    if (!book) {
      return res.status(404).json({ error: 'Book not found' });
    }

    triggerLocalizationIfOwner(role, 'books', book);
    res.json(sanitizeBookForRole(book, role));
  });

  // Quick Add
  app.post('/api/books/quick-add', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const role = req.user?.role;
    const { title, author, genre, language, coverUrl, externalCoverUrl } = req.body || {};
    if (typeof title !== 'string' || !title.trim() || typeof author !== 'string' || !author.trim()) {
      return res.status(400).json({ error: 'Title and Author are mandatory.' });
    }

    const rawCover = String(coverUrl || externalCoverUrl || '').trim();
    if (rawCover && !isSafeCoverUrl(rawCover, { allowDataImage: true })) {
      return res.status(400).json({ error: 'Invalid cover URL. Must be an external HTTP(S) URL or uploaded image.' });
    }

    const bookId = 'book_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
    let resolvedCoverUrl = rawCover;
    let resolvedExternalCover: string | null = rawCover || null;
    let resolvedLocalCoverPath: string | null = null;

    if (rawCover.startsWith('data:image/')) {
      try {
        const savedPath = await saveInlineImageUpload('books', bookId, rawCover);
        if (savedPath) {
          resolvedCoverUrl = savedPath;
          resolvedExternalCover = null;
          resolvedLocalCoverPath = savedPath;
        }
      } catch (imgErr: any) {
        return res.status(400).json({ error: `Invalid uploaded image: ${imgErr?.message || 'Processing failed'}` });
      }
    }

    const newBook: Book = {
      id: bookId,
      title: title.trim(),
      author: author.trim(),
      language: typeof language === 'string' && language.trim() ? language.trim() : 'Russian',
      genre: typeof genre === 'string' ? genre.trim() : '',
      coverUrl: resolvedCoverUrl || undefined,
      externalCoverUrl: resolvedExternalCover,
      localCoverPath: resolvedLocalCoverPath,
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

    if (resolvedExternalCover) {
      triggerLocalizationIfOwner(role, 'books', newBook);
    } else if (!resolvedLocalCoverPath) {
      tryFetchCover(newBook.title, newBook.author)
        .then(async (fetchedUrl) => {
          if (fetchedUrl) {
            await updateBookDocument(newBook.id, {
              coverUrl: fetchedUrl,
              externalCoverUrl: fetchedUrl,
            });
            const latest = booksCache.find((b) => b.id === newBook.id);
            if (latest) {
              triggerLocalizationIfOwner(role, 'books', latest);
            }
          }
        })
        .catch(() => {});
    }

    res.status(201).json(newBook);
  });

  // Full Add book
  app.post('/api/books', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const role = req.user?.role;
    const {
      title, author, language, genre, coverUrl, externalCoverUrl,
      dimaStatus, mashaStatus, dimaDateFinished, mashaDateFinished,
      isbn, notes, description,
    } = req.body || {};

    if (typeof title !== 'string' || !title.trim() || typeof author !== 'string' || !author.trim()) {
      return res.status(400).json({ error: 'Title and Author are mandatory.' });
    }

    const dStatus = dimaStatus || 'Not Read';
    const mStatus = mashaStatus || 'Not Read';
    if (!VALID_READING_STATUSES.has(dStatus) || !VALID_READING_STATUSES.has(mStatus)) {
      return res.status(400).json({ error: 'Invalid reading status value.' });
    }

    const today = getTodayString();
    const rawCover = String(coverUrl || externalCoverUrl || '').trim();
    if (rawCover && !isSafeCoverUrl(rawCover, { allowDataImage: true })) {
      return res.status(400).json({ error: 'Invalid cover URL. Must be an external HTTP(S) URL or uploaded image.' });
    }

    const bookId = 'book_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
    let resolvedCoverUrl = rawCover;
    let resolvedExternalCover: string | null = rawCover || null;
    let resolvedLocalCoverPath: string | null = null;

    if (rawCover.startsWith('data:image/')) {
      try {
        const savedPath = await saveInlineImageUpload('books', bookId, rawCover);
        if (savedPath) {
          resolvedCoverUrl = savedPath;
          resolvedExternalCover = null;
          resolvedLocalCoverPath = savedPath;
        }
      } catch (imgErr: any) {
        return res.status(400).json({ error: `Invalid uploaded image: ${imgErr?.message || 'Processing failed'}` });
      }
    }

    const newBook: Book = {
      id: bookId,
      title: title.trim(),
      author: author.trim(),
      language: typeof language === 'string' && language.trim() ? language.trim() : 'Russian',
      genre: typeof genre === 'string' ? genre.trim() : '',
      coverUrl: resolvedCoverUrl,
      externalCoverUrl: resolvedExternalCover,
      localCoverPath: resolvedLocalCoverPath,
      localizationFailed: false,
      description: typeof description === 'string' ? description.trim() : '',
      dimaStatus: dStatus,
      mashaStatus: mStatus,
      dimaDateFinished: dStatus === 'Finished' ? (typeof dimaDateFinished === 'string' && dimaDateFinished ? dimaDateFinished : today) : undefined,
      mashaDateFinished: mStatus === 'Finished' ? (typeof mashaDateFinished === 'string' && mashaDateFinished ? mashaDateFinished : today) : undefined,
      isbn: typeof isbn === 'string' ? isbn.trim() : '',
      notes: typeof notes === 'string' ? notes.trim() : '',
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

    if (resolvedExternalCover) {
      triggerLocalizationIfOwner(role, 'books', newBook);
    } else if (!resolvedLocalCoverPath) {
      tryFetchCover(newBook.title, newBook.author, newBook.isbn)
        .then(async (foundCover) => {
          if (foundCover) {
            await updateBookDocument(newBook.id, {
              coverUrl: foundCover,
              externalCoverUrl: foundCover,
            });
            const latest = booksCache.find((b) => b.id === newBook.id);
            if (latest) {
              triggerLocalizationIfOwner(role, 'books', latest);
            }
          }
        })
        .catch(() => {});
    }

    res.status(201).json(newBook);
  });

  // Update book (explicit allowlist to prevent mass assignment)
  app.put('/api/books/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const role = req.user?.role;
    const index = booksCache.findIndex((b) => b.id === req.params.id);
    if (index === -1) {
      return res.status(404).json({ error: 'Book not found' });
    }

    const existing = booksCache[index];
    const updates = req.body || {};
    const today = getTodayString();

    const nextTitle = updates.title !== undefined ? String(updates.title).trim() : existing.title;
    const nextAuthor = updates.author !== undefined ? String(updates.author).trim() : existing.author;
    if (!nextTitle || !nextAuthor) {
      return res.status(400).json({ error: 'Title and Author cannot be empty.' });
    }

    const nextDimaStatus = updates.dimaStatus !== undefined ? updates.dimaStatus : existing.dimaStatus;
    const nextMashaStatus = updates.mashaStatus !== undefined ? updates.mashaStatus : existing.mashaStatus;
    if (!VALID_READING_STATUSES.has(nextDimaStatus) || !VALID_READING_STATUSES.has(nextMashaStatus)) {
      return res.status(400).json({ error: 'Invalid reading status value.' });
    }

    let dimaDateFinished = updates.dimaDateFinished !== undefined ? (updates.dimaDateFinished || undefined) : existing.dimaDateFinished;
    if (nextDimaStatus !== existing.dimaStatus) {
      if (nextDimaStatus === 'Finished' && !dimaDateFinished) {
        dimaDateFinished = today;
      } else if (nextDimaStatus !== 'Finished') {
        dimaDateFinished = undefined;
      }
    }

    let mashaDateFinished = updates.mashaDateFinished !== undefined ? (updates.mashaDateFinished || undefined) : existing.mashaDateFinished;
    if (nextMashaStatus !== existing.mashaStatus) {
      if (nextMashaStatus === 'Finished' && !mashaDateFinished) {
        mashaDateFinished = today;
      } else if (nextMashaStatus !== 'Finished') {
        mashaDateFinished = undefined;
      }
    }

    let language = updates.language !== undefined ? String(updates.language) : existing.language;
    if (!language || !language.trim()) {
      language = 'Russian';
    }

    let newCoverUrl = updates.coverUrl !== undefined ? String(updates.coverUrl).trim() : existing.coverUrl;
    if (newCoverUrl && !isSafeCoverUrl(newCoverUrl, { allowDataImage: true })) {
      return res.status(400).json({ error: 'Invalid cover URL. Must be an external HTTP(S) URL or uploaded image.' });
    }
    const isCoverChanged = updates.coverUrl !== undefined && String(updates.coverUrl).trim() !== (existing.coverUrl || '');

    let nextExternalCoverUrl = isCoverChanged
      ? (newCoverUrl || null)
      : (existing.externalCoverUrl || existing.coverUrl || null);
    let nextLocalCoverPath = isCoverChanged ? null : (existing.localCoverPath || null);
    let nextLocalizationFailed = isCoverChanged ? false : (existing.localizationFailed || false);

    if (newCoverUrl && newCoverUrl.startsWith('data:image/')) {
      try {
        const savedPath = await saveInlineImageUpload('books', existing.id, newCoverUrl);
        if (savedPath) {
          newCoverUrl = savedPath;
          nextExternalCoverUrl = null;
          nextLocalCoverPath = savedPath;
          nextLocalizationFailed = false;
        }
      } catch (imgErr: any) {
        return res.status(400).json({ error: `Invalid uploaded image: ${imgErr?.message || 'Processing failed'}` });
      }
    }

    const updatedBook: Book = {
      id: existing.id,
      title: nextTitle,
      author: nextAuthor,
      language: language.trim(),
      genre: updates.genre !== undefined ? String(updates.genre).trim() : existing.genre,
      coverUrl: newCoverUrl,
      externalCoverUrl: nextExternalCoverUrl,
      localCoverPath: nextLocalCoverPath,
      localizationFailed: nextLocalizationFailed,
      description: updates.description !== undefined ? String(updates.description).trim() : existing.description,
      dimaStatus: nextDimaStatus,
      mashaStatus: nextMashaStatus,
      dimaDateFinished,
      mashaDateFinished,
      isbn: updates.isbn !== undefined ? String(updates.isbn).trim() : existing.isbn,
      notes: updates.notes !== undefined ? String(updates.notes).trim() : existing.notes,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };

    booksCache[index] = updatedBook;
    saveBooks();

    try {
      await persistBookToFirestore(updatedBook);
    } catch (err) {
      console.error(`[Firestore] Failed to persist updated book ${updatedBook.id}:`, err);
    }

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

  // Protected cover lookup endpoints
  app.post('/api/lookup-cover', requireAuth, enforceLookupRateLimit, async (req: Request, res: Response) => {
    const { title = '', author = '', isbn = '' } = req.body || {};
    if (!title && !author && !isbn) {
      return res.status(400).json({ error: 'Provide title, author, or isbn' });
    }
    const coverUrl = await tryFetchCover(String(title), String(author), String(isbn));
    res.json({ coverUrl });
  });

  app.get('/api/lookup-cover', requireAuth, enforceLookupRateLimit, async (req: Request, res: Response) => {
    let title = (req.query.title as string) || '';
    let author = (req.query.author as string) || '';
    const isbn = (req.query.isbn as string) || '';

    try {
      if (title.includes('%')) title = decodeURIComponent(title);
      if (author.includes('%')) author = decodeURIComponent(author);
    } catch {}

    if (!title && !author && !isbn) {
      return res.status(400).json({ error: 'Provide title, author, or isbn' });
    }

    const coverUrl = await tryFetchCover(title, author, isbn);
    res.json({ coverUrl });
  });

  // Protected ISBN lookup endpoint
  app.get('/api/lookup-isbn', requireAuth, enforceLookupRateLimit, async (req: Request, res: Response) => {
    const isbn = ((req.query.isbn as string) || '').replace(/[^0-9X]/gi, '');
    if (!isbn) {
      return res.status(400).json({ error: 'Valid ISBN is required' });
    }

    try {
      const olUrl = `https://openlibrary.org/isbn/${isbn}.json`;
      const olRes = await fetch(olUrl, { headers: { 'User-Agent': 'HomeLibraryApp/1.0' }, signal: AbortSignal.timeout(5000) });
      if (olRes.ok) {
        const olData = (await olRes.json()) as any;
        let authorName = '';
        if (
          olData.authors &&
          olData.authors.length > 0 &&
          typeof olData.authors[0]?.key === 'string' &&
          /^\/authors\/[A-Za-z0-9_-]+$/.test(olData.authors[0].key)
        ) {
          try {
            const authorRes = await fetch(`https://openlibrary.org${olData.authors[0].key}.json`, {
              signal: AbortSignal.timeout(4000),
            });
            if (authorRes.ok) {
              const authorData = (await authorRes.json()) as any;
              authorName = authorData.name || '';
            }
          } catch {}
        }

        return res.json({
          title: olData.title || '',
          author: authorName,
          isbn,
          coverUrl: `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg`,
          language: 'Russian',
        });
      }

      const searchUrl = `https://openlibrary.org/search.json?isbn=${isbn}`;
      const searchRes = await fetch(searchUrl, { headers: { 'User-Agent': 'HomeLibraryApp/1.0' }, signal: AbortSignal.timeout(5000) });
      if (searchRes.ok) {
        const sData = (await searchRes.json()) as any;
        if (sData.docs && sData.docs.length > 0) {
          const item = sData.docs[0];
          const coverUrl = item.cover_i
            ? `https://covers.openlibrary.org/b/id/${item.cover_i}-M.jpg`
            : `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg`;
          return res.json({
            title: item.title || '',
            author: item.author_name?.[0] || '',
            isbn,
            coverUrl,
            language: item.language?.[0]
              ? item.language[0] === 'rus'
                ? 'Russian'
                : item.language[0] === 'eng'
                ? 'English'
                : 'Russian'
              : 'Russian',
          });
        }
      }

      res.status(404).json({ error: 'Book not found for ISBN ' + isbn });
    } catch (err: any) {
      res.status(500).json({ error: 'Failed to query ISBN: ' + err.message });
    }
  });

  // Library statistics endpoint
  app.get('/api/stats', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const isGuest = req.user?.role === 'guest';
    const total = booksCache.length;
    const languages = Array.from(new Set(booksCache.map((b) => b.language || 'Russian')));
    const genres = Array.from(new Set(booksCache.map((b) => b.genre).filter(Boolean)));

    if (isGuest) {
      return res.json({ total, languages, genres });
    }

    res.json({
      total,
      dima: {
        finished: booksCache.filter((b) => b.dimaStatus === 'Finished').length,
        reading: booksCache.filter((b) => b.dimaStatus === 'Reading Now').length,
        notRead: booksCache.filter((b) => b.dimaStatus === 'Not Read').length,
      },
      masha: {
        finished: booksCache.filter((b) => b.mashaStatus === 'Finished').length,
        reading: booksCache.filter((b) => b.mashaStatus === 'Reading Now').length,
        notRead: booksCache.filter((b) => b.mashaStatus === 'Not Read').length,
      },
      languages,
      genres,
    });
  });
}
