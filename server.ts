import express, { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '15mb' }));

const DATA_DIR = path.join(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'library.json');
const INITIAL_FILE = path.join(process.cwd(), 'src', 'data', 'initialBooks.json');

interface Book {
  id: string;
  title: string;
  author: string;
  language: string;
  genre: string;
  coverUrl?: string;
  dimaStatus: 'Not Read' | 'Reading Now' | 'Finished';
  mashaStatus: 'Not Read' | 'Reading Now' | 'Finished';
  dimaDateFinished?: string;
  mashaDateFinished?: string;
  isbn?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

// In-memory cache synced to disk
let booksCache: Book[] = [];

function loadBooks(): Book[] {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      booksCache = JSON.parse(raw);
      return booksCache;
    }
  } catch (err) {
    console.error('Error reading library.json, fallback to initial:', err);
  }

  try {
    if (fs.existsSync(INITIAL_FILE)) {
      const raw = fs.readFileSync(INITIAL_FILE, 'utf8');
      booksCache = JSON.parse(raw);
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(DATA_FILE, JSON.stringify(booksCache, null, 2));
      return booksCache;
    }
  } catch (err) {
    console.error('Error reading initialBooks.json:', err);
  }

  booksCache = [];
  return booksCache;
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

// Initialize books on startup
loadBooks();
console.log(`Loaded ${booksCache.length} books in library database.`);

function getTodayString(): string {
  const d = new Date();
  return d.toISOString().split('T')[0];
}

// ================= API ROUTES =================

// Get all books
app.get('/api/books', (req: Request, res: Response) => {
  res.json(booksCache);
});

// Get single book
app.get('/api/books/:id', (req: Request, res: Response) => {
  const book = booksCache.find((b) => b.id === req.params.id);
  if (!book) {
    return res.status(404).json({ error: 'Book not found' });
  }
  res.json(book);
});

// Quick Add (only title & author required)
app.post('/api/books/quick-add', async (req: Request, res: Response) => {
  const { title, author } = req.body;
  if (!title?.trim() || !author?.trim()) {
    return res.status(400).json({ error: 'Title and Author are mandatory.' });
  }

  const newBook: Book = {
    id: 'book_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
    title: title.trim(),
    author: author.trim(),
    language: 'Russian', // Default rule
    genre: '',
    dimaStatus: 'Not Read',
    mashaStatus: 'Not Read',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  booksCache.unshift(newBook);
  saveBooks();

  // Try fetching cover in background
  tryFetchCover(newBook.title, newBook.author).then((coverUrl) => {
    if (coverUrl) {
      newBook.coverUrl = coverUrl;
      saveBooks();
    }
  });

  res.status(201).json(newBook);
});

// Full Add book
app.post('/api/books', async (req: Request, res: Response) => {
  const {
    title,
    author,
    language,
    genre,
    coverUrl,
    dimaStatus,
    mashaStatus,
    dimaDateFinished,
    mashaDateFinished,
    isbn,
    notes,
  } = req.body;

  if (!title?.trim() || !author?.trim()) {
    return res.status(400).json({ error: 'Title and Author are mandatory.' });
  }

  const dStatus = dimaStatus || 'Not Read';
  const mStatus = mashaStatus || 'Not Read';
  const today = getTodayString();

  const newBook: Book = {
    id: 'book_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
    title: title.trim(),
    author: author.trim(),
    language: language?.trim() ? language.trim() : 'Russian',
    genre: genre ? genre.trim() : '',
    coverUrl: coverUrl?.trim() || '',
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

  // If no cover, try to fetch in background
  if (!newBook.coverUrl) {
    tryFetchCover(newBook.title, newBook.author, newBook.isbn).then((foundCover) => {
      if (foundCover) {
        newBook.coverUrl = foundCover;
        saveBooks();
      }
    });
  }

  res.status(201).json(newBook);
});

// Update book
app.put('/api/books/:id', (req: Request, res: Response) => {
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

  const updatedBook: Book = {
    ...existing,
    ...updates,
    language: language.trim(),
    dimaDateFinished,
    mashaDateFinished,
    updatedAt: new Date().toISOString(),
  };

  booksCache[index] = updatedBook;
  saveBooks();

  res.json(updatedBook);
});

// Delete book
app.delete('/api/books/:id', (req: Request, res: Response) => {
  const initialLength = booksCache.length;
  booksCache = booksCache.filter((b) => b.id !== req.params.id);
  if (booksCache.length === initialLength) {
    return res.status(404).json({ error: 'Book not found' });
  }
  saveBooks();
  res.json({ success: true, message: 'Book deleted' });
});

// Helper cover fetcher function
async function tryFetchCover(title: string, author: string, isbn?: string): Promise<string | null> {
  // If ISBN provided, try OpenLibrary ISBN cover
  if (isbn) {
    const cleanIsbn = isbn.replace(/[^0-9X]/gi, '');
    if (cleanIsbn) {
      return `https://covers.openlibrary.org/b/isbn/${cleanIsbn}-M.jpg?default=false`;
    }
  }

  // Try Open Library search
  try {
    const query = `${title} ${author}`.trim();
    const olUrl = `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=4`;
    const olRes = await fetch(olUrl, { headers: { 'User-Agent': 'HomeLibraryApp/1.0' } });
    if (olRes.ok) {
      const olData: any = await olRes.json();
      const docWithCover = olData.docs?.find((d: any) => d.cover_i);
      if (docWithCover?.cover_i) {
        return `https://covers.openlibrary.org/b/id/${docWithCover.cover_i}-M.jpg`;
      }
    }
  } catch (e) {
    // Ignore error
  }

  return null;
}

// Cover search lookup endpoint
app.get('/api/lookup-cover', async (req: Request, res: Response) => {
  const title = (req.query.title as string) || '';
  const author = (req.query.author as string) || '';
  const isbn = (req.query.isbn as string) || '';

  if (!title && !author && !isbn) {
    return res.status(400).json({ error: 'Provide title, author, or isbn' });
  }

  const coverUrl = await tryFetchCover(title, author, isbn);
  res.json({ coverUrl });
});

// ISBN lookup endpoint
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

// Reset data endpoint (if user wants to revert to pristine initial list)
app.post('/api/reset-data', (req: Request, res: Response) => {
  try {
    if (fs.existsSync(INITIAL_FILE)) {
      const raw = fs.readFileSync(INITIAL_FILE, 'utf8');
      booksCache = JSON.parse(raw);
      saveBooks();
      return res.json({ success: true, count: booksCache.length });
    }
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
  res.status(400).json({ error: 'No initial data found' });
});

// Library statistics endpoint
app.get('/api/stats', (req: Request, res: Response) => {
  const total = booksCache.length;
  const dimaFinished = booksCache.filter((b) => b.dimaStatus === 'Finished').length;
  const dimaReading = booksCache.filter((b) => b.dimaStatus === 'Reading Now').length;
  const dimaNotRead = booksCache.filter((b) => b.dimaStatus === 'Not Read').length;

  const mashaFinished = booksCache.filter((b) => b.mashaStatus === 'Finished').length;
  const mashaReading = booksCache.filter((b) => b.mashaStatus === 'Reading Now').length;
  const mashaNotRead = booksCache.filter((b) => b.mashaStatus === 'Not Read').length;

  const languages = Array.from(new Set(booksCache.map((b) => b.language || 'Russian')));
  const genres = Array.from(new Set(booksCache.map((b) => b.genre).filter(Boolean)));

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
