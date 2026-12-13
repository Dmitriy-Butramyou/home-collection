import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Book, ReadingStatus, AuthUser, Vinyl, Game } from './types';
import { Navbar } from './components/Navbar';
import { MasterLibrary } from './components/MasterLibrary';
import { UserDashboard } from './components/UserDashboard';
import { BookDetailModal } from './components/BookDetailModal';
import { QuickAddModal } from './components/QuickAddModal';
import { BarcodeScannerModal } from './components/BarcodeScannerModal';
import { AuthGate } from './components/AuthGate';
import { AccessControlModal } from './components/AccessControlModal';
import { VinylGallery } from './components/VinylGallery';
import { VinylDetailModal } from './components/VinylDetailModal';
import { AddVinylModal } from './components/AddVinylModal';
import { GamesGallery } from './components/GamesGallery';
import { GameDetailModal } from './components/GameDetailModal';
import { AddGameModal } from './components/AddGameModal';
import { CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';

const TOKEN_KEY = 'home_library_auth_token';

function getStoredToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export default function App() {
  // Auth state
  const [authToken, setAuthToken] = useState<string | null>(getStoredToken);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [isAuthChecking, setIsAuthChecking] = useState(true);
  const [allowedProfiles, setAllowedProfiles] = useState<AuthUser[]>([
    { id: 'dima', name: 'Dima', role: 'admin' },
    { id: 'masha', name: 'Masha', role: 'admin' },
  ]);
  const [isAccessControlOpen, setIsAccessControlOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<'users' | 'change-pin' | 'guest-pin'>('users');

  const isGuest = currentUser?.role === 'guest';

  const handleOpenSettings = (tab: 'users' | 'change-pin' | 'guest-pin' = 'users') => {
    if (isGuest) return;
    setSettingsInitialTab(tab);
    setIsAccessControlOpen(true);
  };

  // Books and navigation state - fetched directly from database
  const [books, setBooks] = useState<Book[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [currentTab, setCurrentTab] = useState<'library' | 'dima' | 'masha' | 'vinyls' | 'games'>('library');

  // Guard against unauthorized guest navigation to Dima/Masha corners or settings
  useEffect(() => {
    if (isGuest) {
      if (currentTab === 'dima' || currentTab === 'masha') {
        setCurrentTab('library');
      }
      if (isAccessControlOpen) {
        setIsAccessControlOpen(false);
      }
    }
  }, [isGuest, currentTab, isAccessControlOpen]);

  // Vinyl collection state
  const [vinyls, setVinyls] = useState<Vinyl[]>([]);
  const [isVinylLoading, setIsVinylLoading] = useState(true);
  const [selectedVinyl, setSelectedVinyl] = useState<Vinyl | null>(null);
  const [isAddVinylOpen, setIsAddVinylOpen] = useState(false);

  // Board games state
  const [games, setGames] = useState<Game[]>([]);
  const [isGamesLoading, setIsGamesLoading] = useState(true);
  const [selectedGame, setSelectedGame] = useState<Game | null>(null);
  const [isAddGameOpen, setIsAddGameOpen] = useState(false);
  const [showVinylPrices, setShowVinylPrices] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('home_library_show_vinyl_prices');
      return saved !== null ? JSON.parse(saved) : false;
    } catch {
      return false;
    }
  });

  const handleToggleVinylPrices = () => {
    setShowVinylPrices((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('home_library_show_vinyl_prices', JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  // Modals
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [isBarcodeOpen, setIsBarcodeOpen] = useState(false);

  // ETag refs for zero-overhead conditional polling (304 Not Modified)
  const booksEtagRef = useRef<string | null>(null);
  const vinylsEtagRef = useRef<string | null>(null);
  const gamesEtagRef = useRef<string | null>(null);
  const lastVisibilitySyncRef = useRef<number>(0);

  // Toast feedback with proper timer cleanup
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'info' | 'error' } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((text: string, type: 'success' | 'info' | 'error' = 'success') => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToastMessage({ text, type });
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Authenticated fetch wrapper
  const authFetch = useCallback(
    async (url: string, options: RequestInit = {}) => {
      const headers = new Headers(options.headers || {});
      if (authToken) {
        headers.set('Authorization', `Bearer ${authToken}`);
      }
      const res = await fetch(url, { ...options, headers });
      if (res.status === 401) {
        // Token expired or invalid
        try {
          sessionStorage.removeItem(TOKEN_KEY);
          localStorage.removeItem(TOKEN_KEY);
        } catch {}
        setAuthToken(null);
        setCurrentUser(null);
        throw new Error('Unauthorized');
      }
      return res;
    },
    [authToken]
  );

  // Check auth status on boot
  const checkAuthStatus = useCallback(async () => {
    try {
      const headers: Record<string, string> = {};
      if (authToken) {
        headers['Authorization'] = `Bearer ${authToken}`;
      }
      const res = await fetch('/api/auth/status', { headers });
      if (res.ok) {
        const data = await res.json();
        if (data.allowedProfiles && data.allowedProfiles.length > 0) {
          setAllowedProfiles(data.allowedProfiles);
        }
        if (data.authenticated && data.user) {
          setCurrentUser(data.user);
          // Set active tab to user's dashboard if entering first time as owner
          if (data.user.role === 'guest') {
            setCurrentTab('library');
          } else if (data.user.id === 'dima' || data.user.id === 'masha') {
            setCurrentTab(data.user.id);
          }
        } else {
          setAuthToken(null);
          setCurrentUser(null);
          try {
            sessionStorage.removeItem(TOKEN_KEY);
            localStorage.removeItem(TOKEN_KEY);
          } catch {}
        }
      }
    } catch (err) {
      console.warn('Auth check error:', err);
    } finally {
      setIsAuthChecking(false);
    }
  }, [authToken]);

  useEffect(() => {
    checkAuthStatus();
  }, [checkAuthStatus]);

  // Fetch all books from shared server database (ETag-aware, skips re-render on 304)
  const fetchBooks = useCallback(async () => {
    if (!authToken) return;
    try {
      const headers: Record<string, string> = {};
      if (booksEtagRef.current) {
        headers['If-None-Match'] = booksEtagRef.current;
      }
      const res = await authFetch('/api/books', { headers });
      if (res.status === 304) return;
      if (res.ok) {
        const etag = res.headers.get('ETag');
        if (etag) booksEtagRef.current = etag;
        const data = await res.json();
        if (Array.isArray(data)) {
          setBooks(data);
        }
      }
    } catch (err) {
      console.warn('Could not fetch books from server:', err);
    } finally {
      setIsLoading(false);
    }
  }, [authFetch, authToken]);

  // Fetch all vinyls from shared server database (ETag-aware)
  const fetchVinyls = useCallback(async () => {
    if (!authToken) return;
    try {
      const headers: Record<string, string> = {};
      if (vinylsEtagRef.current) {
        headers['If-None-Match'] = vinylsEtagRef.current;
      }
      const res = await authFetch('/api/vinyls', { headers });
      if (res.status === 304) return;
      if (res.ok) {
        const etag = res.headers.get('ETag');
        if (etag) vinylsEtagRef.current = etag;
        const data = await res.json();
        if (Array.isArray(data)) {
          setVinyls(data);
        }
      }
    } catch (err) {
      console.warn('Could not fetch vinyls from server:', err);
    } finally {
      setIsVinylLoading(false);
    }
  }, [authFetch, authToken]);

  // Fetch all board games from shared server database (ETag-aware)
  const fetchGames = useCallback(async () => {
    if (!authToken) return;
    try {
      const headers: Record<string, string> = {};
      if (gamesEtagRef.current) {
        headers['If-None-Match'] = gamesEtagRef.current;
      }
      const res = await authFetch('/api/games', { headers });
      if (res.status === 304) return;
      if (res.ok) {
        const etag = res.headers.get('ETag');
        if (etag) gamesEtagRef.current = etag;
        const data = await res.json();
        if (Array.isArray(data)) {
          setGames(data);
        }
      }
    } catch (err) {
      console.warn('Could not fetch board games from server:', err);
    } finally {
      setIsGamesLoading(false);
    }
  }, [authFetch, authToken]);

  // Initial load on login
  useEffect(() => {
    if (authToken && currentUser) {
      booksEtagRef.current = null;
      vinylsEtagRef.current = null;
      gamesEtagRef.current = null;
      fetchBooks();
      fetchVinyls();
      fetchGames();
    }
  }, [authToken, currentUser, fetchBooks, fetchVinyls, fetchGames]);

  // Visibility-aware background sync (60s interval, active tab only, pauses when tab is hidden)
  useEffect(() => {
    if (!authToken || !currentUser) return;

    const refreshActiveCollection = () => {
      if (document.hidden) return;
      if (currentTab === 'vinyls') {
        fetchVinyls();
      } else if (currentTab === 'games') {
        fetchGames();
      } else {
        fetchBooks();
      }
    };

    const interval = setInterval(refreshActiveCollection, 60_000);

    const handleVisibilityChange = () => {
      if (document.hidden) return;
      const now = Date.now();
      if (now - lastVisibilitySyncRef.current < 15_000) return;
      lastVisibilitySyncRef.current = now;
      refreshActiveCollection();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [authToken, currentUser, currentTab, fetchBooks, fetchVinyls, fetchGames]);

  // Login handler
  const handleLoginSuccess = (token: string, user: AuthUser, rememberMe?: boolean) => {
    try {
      sessionStorage.setItem(TOKEN_KEY, token);
      if (rememberMe) {
        localStorage.setItem(TOKEN_KEY, token);
      } else {
        localStorage.removeItem(TOKEN_KEY);
      }
    } catch {}
    setAuthToken(token);
    setCurrentUser(user);
    if (user.role === 'guest') {
      setCurrentTab('library');
    } else if (user.id === 'dima' || user.id === 'masha') {
      setCurrentTab(user.id);
    } else {
      setCurrentTab('library');
    }
    showToast(`Welcome, ${user.name}!`);
  };

  // Logout handler
  const handleLogout = async () => {
    try {
      if (authToken) {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${authToken}` },
        });
      }
    } catch {
      // ignore
    } finally {
      try {
        sessionStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(TOKEN_KEY);
      } catch {}
      booksEtagRef.current = null;
      vinylsEtagRef.current = null;
      gamesEtagRef.current = null;
      setAuthToken(null);
      setCurrentUser(null);
      setIsAccessControlOpen(false);
      setCurrentTab('library');
      showToast('Session ended. Library locked.', 'info');
    }
  };

  // Distinct Suggestive vocabularies
  const availableLanguages = useMemo(() => {
    const set = new Set<string>(['Russian', 'English', 'German', 'Belarusian']);
    books.forEach((b) => {
      if (b.language) set.add(b.language);
    });
    return Array.from(set);
  }, [books]);

  const availableGenres = useMemo(() => {
    const set = new Set<string>(['Detective', 'Thriller', 'Science Fiction', 'Popular Science', 'Adventures', 'Magic']);
    books.forEach((b) => {
      if (b.genre?.trim()) set.add(b.genre.trim());
    });
    return Array.from(set);
  }, [books]);

  // Quick Status Toggle (Not Read -> Reading Now -> Finished) with rollback on error
  const handleUpdateStatus = async (
    bookId: string,
    user: 'dima' | 'masha',
    newStatus: ReadingStatus
  ) => {
    const today = new Date().toISOString().split('T')[0];
    const previousBook = books.find((b) => b.id === bookId);
    if (!previousBook) return;

    const optimisticBook: Book =
      user === 'dima'
        ? {
            ...previousBook,
            dimaStatus: newStatus,
            dimaDateFinished: newStatus === 'Finished' ? (previousBook.dimaDateFinished || today) : undefined,
          }
        : {
            ...previousBook,
            mashaStatus: newStatus,
            mashaDateFinished: newStatus === 'Finished' ? (previousBook.mashaDateFinished || today) : undefined,
          };

    // Optimistic UI update
    setBooks((prev) => prev.map((b) => (b.id === bookId ? optimisticBook : b)));
    setSelectedBook((prev) => (prev && prev.id === bookId ? optimisticBook : prev));

    const userName = user === 'dima' ? 'Dima' : 'Masha';

    try {
      const updates =
        user === 'dima'
          ? { dimaStatus: newStatus }
          : { mashaStatus: newStatus };

      const res = await authFetch(`/api/books/${bookId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Failed to update reading status');
      }

      const saved: Book = await res.json();
      booksEtagRef.current = null;
      setBooks((prev) => prev.map((b) => (b.id === bookId ? saved : b)));
      setSelectedBook((prev) => (prev && prev.id === bookId ? saved : prev));
      showToast(`${userName}: marked "${saved.title.slice(0, 24)}" as ${newStatus}`);
    } catch (err: any) {
      console.error('Failed to sync status update to server:', err);
      // Rollback optimistic change
      setBooks((prev) => prev.map((b) => (b.id === bookId ? previousBook : b)));
      setSelectedBook((prev) => (prev && prev.id === bookId ? previousBook : prev));
      showToast(err?.message || 'Failed to save status change.', 'error');
    }
  };

  // Full Save from BookDetailModal (syncs selectedBook & rolls back on error)
  const handleSaveBook = async (updated: Book) => {
    const previousBook = books.find((b) => b.id === updated.id);
    setBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
    setSelectedBook(updated);

    try {
      const res = await authFetch(`/api/books/${updated.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Failed to save book');
      }

      const saved: Book = await res.json();
      booksEtagRef.current = null;
      setBooks((prev) => prev.map((b) => (b.id === saved.id ? saved : b)));
      setSelectedBook((prev) => (prev && prev.id === saved.id ? saved : prev));
      showToast(`Updated "${saved.title}"`);
    } catch (err: any) {
      console.error('Failed to save book to server:', err);
      if (previousBook) {
        setBooks((prev) => prev.map((b) => (b.id === updated.id ? previousBook : b)));
        setSelectedBook((prev) => (prev && prev.id === updated.id ? previousBook : prev));
      }
      showToast(err?.message || 'Failed to save changes to server.', 'error');
    }
  };

  // Delete Book with rollback on error
  const handleDeleteBook = async (id: string) => {
    const bookToDelete = books.find((b) => b.id === id);
    const previousBooks = books;
    setBooks((prev) => prev.filter((b) => b.id !== id));
    setSelectedBook((prev) => (prev && prev.id === id ? null : prev));

    try {
      const res = await authFetch(`/api/books/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Failed to delete book');
      }
      booksEtagRef.current = null;
      showToast(`Deleted "${bookToDelete?.title || 'Book'}"`, 'info');
    } catch (err: any) {
      console.error('Failed to delete book from server:', err);
      setBooks(previousBooks);
      if (bookToDelete) {
        setSelectedBook(bookToDelete);
      }
      showToast(err?.message || 'Failed to delete book.', 'error');
    }
  };

  // Quick Add (Title + Author mandatory, coverUrl optional) — no phantom local fallback
  const handleQuickAdd = async (
    title: string,
    author: string,
    genre?: string,
    language?: string,
    coverUrl?: string
  ) => {
    const res = await authFetch('/api/books/quick-add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        author,
        genre,
        language: language || 'Russian',
        coverUrl: coverUrl || undefined,
      }),
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      const msg = errBody.error || 'Failed to add book to library.';
      showToast(msg, 'error');
      throw new Error(msg);
    }

    const createdBook = await res.json();
    booksEtagRef.current = null;
    setBooks((prev) => [createdBook, ...prev]);
    showToast(`Added "${createdBook.title}" to library!`);
  };

  // Add Book from Barcode Scan
  const handleBookScannedAndAdded = async (bookData: {
    title: string;
    author: string;
    isbn?: string;
    coverUrl?: string;
    language?: string;
    genre?: string;
  }) => {
    const res = await authFetch('/api/books', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...bookData,
        language: bookData.language || 'Russian',
        dimaStatus: 'Not Read',
        mashaStatus: 'Not Read',
      }),
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      const msg = errBody.error || 'Failed to save scanned book.';
      showToast(msg, 'error');
      throw new Error(msg);
    }

    const created = await res.json();
    booksEtagRef.current = null;
    setBooks((prev) => [created, ...prev]);
    showToast(`Scanned and added "${created.title}"!`);
  };

  // Vinyl Collection CRUD Handlers
  const handleAddVinyl = async (vinylData: {
    artist: string;
    title: string;
    price?: number | null;
    coverUrl?: string;
    dateAdded?: string;
  }) => {
    try {
      const res = await authFetch('/api/vinyls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(vinylData),
      });

      if (res.ok) {
        const created = await res.json();
        vinylsEtagRef.current = null;
        setVinyls((prev) => [created, ...prev]);
        showToast(`Added "${created.title}" by ${created.artist}!`);
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || 'Failed to add vinyl record.', 'error');
      }
    } catch (err: any) {
      console.error('Add vinyl error:', err);
      showToast(err?.message || 'Failed to add vinyl record.', 'error');
    }
  };

  const handleSaveVinyl = async (id: string, updates: Partial<Vinyl>) => {
    try {
      const res = await authFetch(`/api/vinyls/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });

      if (res.ok) {
        const updated = await res.json();
        vinylsEtagRef.current = null;
        setVinyls((prev) => prev.map((v) => (v.id === id ? updated : v)));
        setSelectedVinyl(updated);
        showToast(`Updated "${updated.title}"!`);
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || 'Failed to update vinyl record.', 'error');
      }
    } catch (err: any) {
      console.error('Update vinyl error:', err);
      showToast(err?.message || 'Failed to update vinyl record.', 'error');
    }
  };

  const handleDeleteVinyl = async (id: string) => {
    try {
      const res = await authFetch(`/api/vinyls/${id}`, {
        method: 'DELETE',
      });

      if (res.ok) {
        vinylsEtagRef.current = null;
        setVinyls((prev) => prev.filter((v) => v.id !== id));
        setSelectedVinyl(null);
        showToast('Record deleted from collection.');
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || 'Failed to delete vinyl record.', 'error');
      }
    } catch (err: any) {
      console.error('Delete vinyl error:', err);
      showToast(err?.message || 'Failed to delete vinyl record.', 'error');
    }
  };

  // Board Games CRUD Operations
  const handleAddGame = async (gameData: {
    title: string;
    minPlayers: number;
    maxPlayers: number;
    playingTime: number;
    coverUrl?: string;
    description?: string;
  }) => {
    try {
      const res = await authFetch('/api/games', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(gameData),
      });

      if (res.ok) {
        const created: Game = await res.json();
        gamesEtagRef.current = null;
        setGames((prev) => [created, ...prev]);
        showToast(`Added "${created.title}" to games collection!`);
      } else {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to create game');
      }
    } catch (err: any) {
      console.error('Add game error:', err);
      showToast(err?.message || 'Could not add game. Please try again.', 'error');
    }
  };

  const handleSaveGame = async (id: string, updates: Partial<Game>) => {
    try {
      const res = await authFetch(`/api/games/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });

      if (res.ok) {
        const updated: Game = await res.json();
        gamesEtagRef.current = null;
        setGames((prev) => prev.map((g) => (g.id === id ? updated : g)));
        if (selectedGame && selectedGame.id === id) {
          setSelectedGame(updated);
        }
        showToast(`Updated "${updated.title}"!`);
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || 'Failed to update game.', 'error');
      }
    } catch (err: any) {
      console.error('Update game error:', err);
      showToast(err?.message || 'Failed to update game.', 'error');
    }
  };

  const handleDeleteGame = async (id: string) => {
    try {
      const res = await authFetch(`/api/games/${id}`, {
        method: 'DELETE',
      });

      if (res.ok) {
        gamesEtagRef.current = null;
        setGames((prev) => prev.filter((g) => g.id !== id));
        setSelectedGame(null);
        showToast('Board game deleted from collection.');
      } else {
        const err = await res.json().catch(() => ({}));
        showToast(err.error || 'Failed to delete game.', 'error');
      }
    } catch (err: any) {
      console.error('Delete game error:', err);
      showToast(err?.message || 'Failed to delete game.', 'error');
    }
  };

  // Counters for badges
  const dimaReadingCount = useMemo(
    () => books.filter((b) => b.dimaStatus === 'Reading Now').length,
    [books]
  );
  const mashaReadingCount = useMemo(
    () => books.filter((b) => b.mashaStatus === 'Reading Now').length,
    [books]
  );

  // If verifying initial session
  if (isAuthChecking) {
    return (
      <div className="min-h-screen bg-stone-950 flex flex-col items-center justify-center text-stone-300">
        <Loader2 className="w-8 h-8 text-amber-500 animate-spin mb-3" />
        <p className="text-xs font-semibold text-stone-400">Verifying secure library access...</p>
      </div>
    );
  }

  // If not authenticated, display secure AuthGate lock screen
  if (!authToken || !currentUser) {
    return (
      <AuthGate
        allowedProfiles={allowedProfiles}
        onLoginSuccess={handleLoginSuccess}
      />
    );
  }

  // If loading books directly from database for the first time
  if (isLoading && books.length === 0) {
    return (
      <div className="min-h-screen bg-stone-950 flex flex-col items-center justify-center text-stone-300">
        <Loader2 className="w-8 h-8 text-amber-500 animate-spin mb-3" />
        <p className="text-xs font-semibold text-stone-400">Loading library from database...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-100 dark:bg-stone-950 text-stone-900 dark:text-stone-100 flex flex-col antialiased selection:bg-amber-200 dark:selection:bg-amber-900">
      {/* Top / Bottom Navigation */}
      <Navbar
        currentTab={currentTab}
        onChangeTab={setCurrentTab}
        onOpenQuickAdd={() => {
          if (isGuest) return;
          if (currentTab === 'vinyls') {
            setIsAddVinylOpen(true);
          } else if (currentTab === 'games') {
            setIsAddGameOpen(true);
          } else {
            setIsQuickAddOpen(true);
          }
        }}
        onOpenBarcodeScan={() => {
          if (!isGuest) setIsBarcodeOpen(true);
        }}
        onOpenAccessSettings={() => handleOpenSettings('users')}
        onLogout={handleLogout}
        currentUser={currentUser}
        dimaReadingCount={dimaReadingCount}
        mashaReadingCount={mashaReadingCount}
        totalBooks={books.length}
        totalVinyls={vinyls.length}
        totalGames={games.length}
      />

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 pt-5 sm:pt-6">
        {/* Primary Views */}
        {currentTab === 'library' && (
          <MasterLibrary
            books={books}
            onSelectBook={(b) => setSelectedBook(b)}
            onUpdateStatus={handleUpdateStatus}
            onOpenQuickAdd={() => setIsQuickAddOpen(true)}
            onOpenBarcodeScan={() => setIsBarcodeOpen(true)}
            onOpenSettings={handleOpenSettings}
            availableLanguages={availableLanguages}
            availableGenres={availableGenres}
            isGuest={isGuest}
            authToken={authToken || ''}
          />
        )}

        {currentTab === 'dima' && (
          <UserDashboard
            user="dima"
            userName="Dima"
            books={books}
            onSelectBook={(b) => setSelectedBook(b)}
            onUpdateStatus={handleUpdateStatus}
          />
        )}

        {currentTab === 'masha' && (
          <UserDashboard
            user="masha"
            userName="Masha"
            books={books}
            onSelectBook={(b) => setSelectedBook(b)}
            onUpdateStatus={handleUpdateStatus}
          />
        )}

        {/* Vinyl Collection Shared View */}
        {currentTab === 'vinyls' && (
          <VinylGallery
            vinyls={vinyls}
            isLoading={isVinylLoading}
            onSelectVinyl={(v) => setSelectedVinyl(v)}
            onOpenAddModal={() => setIsAddVinylOpen(true)}
            authToken={authToken}
            showPrices={showVinylPrices}
            onToggleShowPrices={handleToggleVinylPrices}
            isGuest={isGuest}
          />
        )}

        {/* Board Games Module Shared View */}
        {currentTab === 'games' && (
          <GamesGallery
            games={games}
            isLoading={isGamesLoading}
            onSelectGame={(g) => setSelectedGame(g)}
            onOpenAddModal={() => setIsAddGameOpen(true)}
            authToken={authToken}
            isGuest={isGuest}
          />
        )}
      </main>

      {/* Toast Notification */}
      {toastMessage && (
        <div
          className={`fixed bottom-20 sm:bottom-6 right-4 z-50 flex items-center gap-2 px-4 py-2.5 rounded-xl text-white shadow-xl border text-xs font-semibold animate-in fade-in slide-in-from-bottom-2 duration-150 ${
            toastMessage.type === 'error'
              ? 'bg-rose-950 border-rose-700 text-rose-100'
              : 'bg-stone-900 border-stone-700'
          }`}
        >
          {toastMessage.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Book Detail Modal */}
      {selectedBook && (
        <BookDetailModal
          book={selectedBook}
          onClose={() => setSelectedBook(null)}
          onSave={handleSaveBook}
          onDelete={handleDeleteBook}
          availableLanguages={availableLanguages}
          availableGenres={availableGenres}
          authToken={authToken}
          isGuest={isGuest}
        />
      )}

      {/* Quick Add Modal */}
      {isQuickAddOpen && (
        <QuickAddModal
          isOpen={isQuickAddOpen}
          onClose={() => setIsQuickAddOpen(false)}
          onQuickAdd={handleQuickAdd}
          onOpenFullAddWithBarcode={() => {
            setIsQuickAddOpen(false);
            setIsBarcodeOpen(true);
          }}
          availableLanguages={availableLanguages}
          availableGenres={availableGenres}
          authToken={authToken}
        />
      )}

      {/* Barcode Scanner Modal */}
      {isBarcodeOpen && (
        <BarcodeScannerModal
          isOpen={isBarcodeOpen}
          onClose={() => setIsBarcodeOpen(false)}
          onBookScannedAndAdded={handleBookScannedAndAdded}
          authToken={authToken}
        />
      )}

      {/* Vinyl Detail Modal */}
      {selectedVinyl && (
        <VinylDetailModal
          vinyl={selectedVinyl}
          onClose={() => setSelectedVinyl(null)}
          onSave={handleSaveVinyl}
          onDelete={handleDeleteVinyl}
          authToken={authToken}
          showPrices={showVinylPrices}
          isGuest={isGuest}
        />
      )}

      {/* Add Vinyl Modal */}
      {isAddVinylOpen && (
        <AddVinylModal
          isOpen={isAddVinylOpen}
          onClose={() => setIsAddVinylOpen(false)}
          onAddVinyl={handleAddVinyl}
          authToken={authToken}
        />
      )}

      {/* Board Game Detail Modal */}
      {selectedGame && (
        <GameDetailModal
          game={selectedGame}
          onClose={() => setSelectedGame(null)}
          onSave={handleSaveGame}
          onDelete={handleDeleteGame}
          authToken={authToken}
          isGuest={isGuest}
        />
      )}

      {/* Add Board Game Modal */}
      {isAddGameOpen && (
        <AddGameModal
          isOpen={isAddGameOpen}
          onClose={() => setIsAddGameOpen(false)}
          onAddGame={handleAddGame}
          authToken={authToken}
        />
      )}

      {/* Access Control & Security Modal */}
      {isAccessControlOpen && currentUser && (
        <AccessControlModal
          isOpen={isAccessControlOpen}
          onClose={() => setIsAccessControlOpen(false)}
          currentUser={currentUser}
          authToken={authToken}
          onLogout={handleLogout}
          onUserListChanged={checkAuthStatus}
          totalBooks={books.length}
          initialTab={settingsInitialTab}
        />
      )}
    </div>
  );
}
