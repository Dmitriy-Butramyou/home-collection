import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Book, ReadingStatus } from './types';
import { Navbar } from './components/Navbar';
import { MasterLibrary } from './components/MasterLibrary';
import { UserDashboard } from './components/UserDashboard';
import { BookDetailModal } from './components/BookDetailModal';
import { QuickAddModal } from './components/QuickAddModal';
import { BarcodeScannerModal } from './components/BarcodeScannerModal';
import initialBooksData from './data/initialBooks.json';
import { CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';

export default function App() {
  const [books, setBooks] = useState<Book[]>(initialBooksData as Book[]);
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

  // Fetch all books from shared server database
  const fetchBooks = useCallback(async () => {
    try {
      const res = await fetch('/api/books');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          setBooks(data);
        }
      }
    } catch (err) {
      console.warn('Could not fetch from server, using local data:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBooks();
    // Auto-refresh every 8 seconds for real-time sync across Dima & Masha's devices
    const interval = setInterval(fetchBooks, 8000);
    return () => clearInterval(interval);
  }, [fetchBooks]);

  // Distinct Suggestive vocabularies
  const availableLanguages = useMemo(() => {
    const set = new Set<string>(['Russian', 'English', 'German', 'Belarusian']);
    books.forEach((b) => {
      if (b.language) set.add(b.language);
    });
    return Array.from(set);
  }, [books]);

  const availableGenres = useMemo(() => {
    const set = new Set<string>(['Magic', 'Детектив', 'Приключения', 'Классика', 'Научпоп', 'Фантастика', 'Триллер']);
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

      await fetch(`/api/books/${bookId}`, {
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
      await fetch(`/api/books/${updated.id}`, {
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
      await fetch(`/api/books/${id}`, { method: 'DELETE' });
    } catch (err) {
      console.error('Failed to delete book from server:', err);
    }
  };

  // Quick Add (Title + Author mandatory)
  const handleQuickAdd = async (title: string, author: string, genre?: string, language?: string) => {
    try {
      const res = await fetch('/api/books/quick-add', {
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
      const res = await fetch('/api/books', {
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

  return (
    <div className="min-h-screen bg-stone-100 dark:bg-stone-950 text-stone-900 dark:text-stone-100 flex flex-col antialiased selection:bg-amber-200 dark:selection:bg-amber-900">
      {/* Top / Bottom Navigation */}
      <Navbar
        currentTab={currentTab}
        onChangeTab={setCurrentTab}
        onOpenQuickAdd={() => setIsQuickAddOpen(true)}
        onOpenBarcodeScan={() => setIsBarcodeOpen(true)}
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

      {/* Barcode Scanner Modal */}
      <BarcodeScannerModal
        isOpen={isBarcodeOpen}
        onClose={() => setIsBarcodeOpen(false)}
        onBookScannedAndAdded={handleBookScannedAndAdded}
      />
    </div>
  );
}
