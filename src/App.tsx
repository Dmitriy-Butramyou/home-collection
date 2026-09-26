import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Book, ReadingStatus, AuthUser } from './types';
import { Navbar } from './components/Navbar';
import { MasterLibrary } from './components/MasterLibrary';
import { UserDashboard } from './components/UserDashboard';
import { BookDetailModal } from './components/BookDetailModal';
import { QuickAddModal } from './components/QuickAddModal';
import { BarcodeScannerModal } from './components/BarcodeScannerModal';
import { AuthGate } from './components/AuthGate';
import { AccessControlModal } from './components/AccessControlModal';
import { CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';

const TOKEN_KEY = 'home_library_auth_token';

export default function App() {
  // Auth state
  const [authToken, setAuthToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [isAuthChecking, setIsAuthChecking] = useState(true);
  const [allowedProfiles, setAllowedProfiles] = useState<AuthUser[]>([
    { id: 'dima', name: 'Dima', role: 'admin' },
    { id: 'masha', name: 'Masha', role: 'admin' },
  ]);
  const [isAccessControlOpen, setIsAccessControlOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<'users' | 'export' | 'change-pin' | 'add-user'>('users');

  const handleOpenSettings = (tab: 'users' | 'export' | 'change-pin' | 'add-user' = 'users') => {
    setSettingsInitialTab(tab);
    setIsAccessControlOpen(true);
  };

  // Books and navigation state - fetched directly from database
  const [books, setBooks] = useState<Book[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [currentTab, setCurrentTab] = useState<'library' | 'dima' | 'masha'>('library');

  // Modals
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [isBarcodeOpen, setIsBarcodeOpen] = useState(false);

  // Toast feedback
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'info' } | null>(null);

  const showToast = (text: string, type: 'success' | 'info' = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => setToastMessage(null), 3000);
  };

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
        localStorage.removeItem(TOKEN_KEY);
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
          // Set active tab to user's dashboard if entering first time
          if (data.user.id === 'dima' || data.user.id === 'masha') {
            setCurrentTab(data.user.id);
          }
        } else {
          setAuthToken(null);
          setCurrentUser(null);
          localStorage.removeItem(TOKEN_KEY);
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

  // Fetch all books from shared server database (requires auth)
  const fetchBooks = useCallback(async () => {
    if (!authToken) return;
    try {
      const res = await authFetch('/api/books');
      if (res.ok) {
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

  useEffect(() => {
    if (authToken && currentUser) {
      fetchBooks();
      // Auto-refresh every 8 seconds for real-time sync across Dima & Masha's devices
      const interval = setInterval(fetchBooks, 8000);
      return () => clearInterval(interval);
    }
  }, [authToken, currentUser, fetchBooks]);

  // Login handler
  const handleLoginSuccess = (token: string, user: AuthUser) => {
    localStorage.setItem(TOKEN_KEY, token);
    setAuthToken(token);
    setCurrentUser(user);
    if (user.id === 'dima' || user.id === 'masha') {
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
      localStorage.removeItem(TOKEN_KEY);
      setAuthToken(null);
      setCurrentUser(null);
      setIsAccessControlOpen(false);
      showToast('Library locked.', 'info');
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

  // Quick Status Toggle (Not Read -> Reading Now -> Finished)
  const handleUpdateStatus = async (
    bookId: string,
    user: 'dima' | 'masha',
    newStatus: ReadingStatus
  ) => {
    const today = new Date().toISOString().split('T')[0];

    // Optimistic UI update
    setBooks((prev) =>
      prev.map((b) => {
        if (b.id !== bookId) return b;
        if (user === 'dima') {
          return {
            ...b,
            dimaStatus: newStatus,
            dimaDateFinished: newStatus === 'Finished' ? (b.dimaDateFinished || today) : undefined,
          };
        } else {
          return {
            ...b,
            mashaStatus: newStatus,
            mashaDateFinished: newStatus === 'Finished' ? (b.mashaDateFinished || today) : undefined,
          };
        }
      })
    );

    const targetBook = books.find((b) => b.id === bookId);
    const userName = user === 'dima' ? 'Dima' : 'Masha';
    showToast(`${userName}: marked "${targetBook?.title.slice(0, 20)}..." as ${newStatus}`);

    try {
      const updates =
        user === 'dima'
          ? { dimaStatus: newStatus }
          : { mashaStatus: newStatus };

      await authFetch(`/api/books/${bookId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
    } catch (err) {
      console.error('Failed to sync status update to server:', err);
    }
  };

  // Full Save from BookDetailModal
  const handleSaveBook = async (updated: Book) => {
    setBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
    showToast(`Updated "${updated.title}"`);

    try {
      await authFetch(`/api/books/${updated.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      });
    } catch (err) {
      console.error('Failed to save book to server:', err);
    }
  };

  // Delete Book
  const handleDeleteBook = async (id: string) => {
    const bookToDelete = books.find((b) => b.id === id);
    setBooks((prev) => prev.filter((b) => b.id !== id));
    showToast(`Deleted "${bookToDelete?.title || 'Book'}"`, 'info');

    try {
      await authFetch(`/api/books/${id}`, { method: 'DELETE' });
    } catch (err) {
      console.error('Failed to delete book from server:', err);
    }
  };

  // Quick Add (Title + Author mandatory)
  const handleQuickAdd = async (title: string, author: string, genre?: string, language?: string) => {
    try {
      const res = await authFetch('/api/books/quick-add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          author,
          genre,
          language: language || 'Russian',
        }),
      });

      if (res.ok) {
        const createdBook = await res.json();
        setBooks((prev) => [createdBook, ...prev]);
        showToast(`Added "${createdBook.title}" to library!`);
      } else {
        throw new Error('Server returned error');
      }
    } catch (err) {
      console.error('Quick add failed:', err);
      // Fallback local create
      const fallbackBook: Book = {
        id: 'book_' + Date.now(),
        title,
        author,
        language: language || 'Russian',
        genre: genre || '',
        dimaStatus: 'Not Read',
        mashaStatus: 'Not Read',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setBooks((prev) => [fallbackBook, ...prev]);
      showToast(`Added "${fallbackBook.title}"!`);
    }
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
    try {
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

      if (res.ok) {
        const created = await res.json();
        setBooks((prev) => [created, ...prev]);
        showToast(`Scanned and added "${created.title}"!`);
      }
    } catch (err) {
      console.error('Barcode add error:', err);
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
        onOpenQuickAdd={() => setIsQuickAddOpen(true)}
        onOpenBarcodeScan={() => setIsBarcodeOpen(true)}
        onOpenAccessSettings={() => handleOpenSettings('users')}
        currentUser={currentUser}
        dimaReadingCount={dimaReadingCount}
        mashaReadingCount={mashaReadingCount}
        totalBooks={books.length}
      />

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 pt-5 sm:pt-6">
        {/* Three Primary Views */}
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
      </main>

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-20 sm:bottom-6 right-4 z-50 flex items-center gap-2 px-4 py-2.5 rounded-xl bg-stone-900 text-white shadow-xl border border-stone-700 text-xs font-semibold animate-in fade-in slide-in-from-bottom-2 duration-150">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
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
        />
      )}

      {/* Barcode Scanner Modal */}
      {isBarcodeOpen && (
        <BarcodeScannerModal
          isOpen={isBarcodeOpen}
          onClose={() => setIsBarcodeOpen(false)}
          onBookScannedAndAdded={handleBookScannedAndAdded}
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
