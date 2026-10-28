import React, { useState, useMemo } from 'react';
import { Book, ReadingStatus } from '../types';
import { BookCard } from './BookCard';
import { BookCover } from './BookCover';
import {
  Bookmark,
  CheckCircle2,
  Clock,
  Search,
  Sparkles,
  TrendingUp,
  Award,
  ChevronRight,
  BookOpen,
  Filter,
} from 'lucide-react';

interface UserDashboardProps {
  user: 'dima' | 'masha';
  userName: string;
  books: Book[];
  onSelectBook: (book: Book) => void;
  onUpdateStatus: (bookId: string, user: 'dima' | 'masha', newStatus: ReadingStatus) => void;
}

export const UserDashboard: React.FC<UserDashboardProps> = ({
  user,
  userName,
  books,
  onSelectBook,
  onUpdateStatus,
}) => {
  const [activeTab, setActiveTab] = useState<'to-read' | 'finished' | 'all'>('to-read');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGenre, setSelectedGenre] = useState<string>('all');
  const [selectedLang, setSelectedLang] = useState<string>('all');

  const userAccent = user === 'dima' ? 'amber' : 'rose';
  const avatarBg = user === 'dima' ? 'bg-amber-800' : 'bg-rose-700';

  // Metrics
  const readingNowBooks = useMemo(() => {
    return books.filter((b) => (user === 'dima' ? b.dimaStatus === 'Reading Now' : b.mashaStatus === 'Reading Now'));
  }, [books, user]);

  const finishedBooks = useMemo(() => {
    return books.filter((b) => (user === 'dima' ? b.dimaStatus === 'Finished' : b.mashaStatus === 'Finished'));
  }, [books, user]);

  const toReadBooks = useMemo(() => {
    return books.filter((b) => (user === 'dima' ? b.dimaStatus === 'Not Read' : b.mashaStatus === 'Not Read'));
  }, [books, user]);

  const totalBooks = books.length;
  const finishedCount = finishedBooks.length;
  const percentFinished = totalBooks > 0 ? Math.round((finishedCount / totalBooks) * 100) : 0;

  // Filtered To-Read / Finished list
  const filteredList = useMemo(() => {
    let list = activeTab === 'to-read' ? toReadBooks : activeTab === 'finished' ? finishedBooks : books;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (b) => b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q)
      );
    }

    if (selectedGenre !== 'all') {
      list = list.filter((b) => b.genre === selectedGenre);
    }

    if (selectedLang !== 'all') {
      list = list.filter((b) => (b.language || 'Russian') === selectedLang);
    }

    // Default alphabetical by Author
    return [...list].sort((a, b) => a.author.localeCompare(b.author, 'ru'));
  }, [activeTab, toReadBooks, finishedBooks, books, searchQuery, selectedGenre, selectedLang]);

  const genres = useMemo(() => {
    return Array.from(new Set(books.map((b) => b.genre).filter(Boolean)));
  }, [books]);

  const languages = useMemo(() => {
    return Array.from(new Set(books.map((b) => b.language || 'Russian')));
  }, [books]);

  return (
    <div id={`dashboard-${user}`} className="space-y-6 pb-20">
      {/* Header Profile & Personal Stats */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-stone-900 via-stone-800 to-stone-900 text-white p-5 sm:p-6 shadow-xl border border-stone-700/60">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="flex items-center gap-3.5">
            <div className={`w-14 h-14 rounded-2xl ${avatarBg} text-white flex items-center justify-center text-2xl font-bold shadow-lg ring-4 ring-white/10`}>
              {userName.charAt(0)}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-editorial text-2xl sm:text-3xl font-bold tracking-tight">
                  {userName}&apos;s Reading Space
                </h1>
              </div>
              <p className="text-xs text-stone-300 mt-0.5">
                Personal collection tracker & reading journal
              </p>
            </div>
          </div>

          {/* Stat Cards */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
            {/* Finished Stat */}
            <div className="bg-white/10 backdrop-blur-md rounded-xl p-3 border border-white/10 text-center">
              <div className="flex items-center justify-center gap-1 text-[11px] text-emerald-400 font-semibold mb-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Finished</span>
              </div>
              <div className="text-2xl sm:text-3xl font-bold font-editorial">
                {finishedCount}
              </div>
              <div className="text-[10px] text-stone-400 mt-0.5">
                {percentFinished}% of library
              </div>
            </div>

            {/* Reading Now Stat */}
            <div className="bg-white/10 backdrop-blur-md rounded-xl p-3 border border-white/10 text-center">
              <div className="flex items-center justify-center gap-1 text-[11px] text-amber-400 font-semibold mb-1">
                <Bookmark className="w-3.5 h-3.5" />
                <span>Reading</span>
              </div>
              <div className="text-2xl sm:text-3xl font-bold font-editorial">
                {readingNowBooks.length}
              </div>
              <div className="text-[10px] text-stone-400 mt-0.5">
                in progress
              </div>
            </div>

            {/* To Read Stat */}
            <div className="bg-white/10 backdrop-blur-md rounded-xl p-3 border border-white/10 text-center">
              <div className="flex items-center justify-center gap-1 text-[11px] text-stone-300 font-semibold mb-1">
                <Clock className="w-3.5 h-3.5" />
                <span>To Read</span>
              </div>
              <div className="text-2xl sm:text-3xl font-bold font-editorial">
                {toReadBooks.length}
              </div>
              <div className="text-[10px] text-stone-400 mt-0.5">
                on shelf
              </div>
            </div>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="mt-5 pt-4 border-t border-white/10">
          <div className="flex items-center justify-between text-xs text-stone-300 mb-1.5 font-medium">
            <span>Library Completion Progress</span>
            <span className="font-semibold text-white">{finishedCount} / {totalBooks} books</span>
          </div>
          <div className="w-full h-2 bg-stone-700/80 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-500 rounded-full ${
                user === 'dima' ? 'bg-amber-500' : 'bg-rose-500'
              }`}
              style={{ width: `${percentFinished}%` }}
            />
          </div>
        </div>
      </div>

      {/* SECTION: READING NOW (PROMINENT SECTION) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bookmark className={`w-5 h-5 ${user === 'dima' ? 'text-amber-800' : 'text-rose-700'}`} />
            <h2 className="font-editorial text-xl font-bold text-stone-900 dark:text-stone-100">
              Currently Reading Now ({readingNowBooks.length})
            </h2>
          </div>
          <span className="text-xs text-stone-500">
            {readingNowBooks.length === 0 ? 'None in progress' : ''}
          </span>
        </div>

        {readingNowBooks.length === 0 ? (
          <div className="p-6 rounded-2xl bg-stone-50 dark:bg-stone-900/60 border border-dashed border-stone-300 dark:border-stone-800 text-center">
            <BookOpen className="w-8 h-8 text-stone-400 mx-auto mb-2 opacity-70" />
            <p className="text-sm font-semibold text-stone-800 dark:text-stone-200">
              {userName} is not reading any books right now.
            </p>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 max-w-sm mx-auto">
              Browse the To-Read list below and click &ldquo;Start Reading&rdquo; on any book to track your current read!
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {readingNowBooks.map((book) => (
              <div
                key={book.id}
                id={`reading-now-card-${book.id}`}
                onClick={() => onSelectBook(book)}
                className="group p-4 bg-white dark:bg-stone-900 rounded-xl border-2 border-amber-500/40 dark:border-amber-600/40 shadow-sm hover:shadow-md transition-all cursor-pointer flex gap-3.5 items-center justify-between"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <BookCover
                    title={book.title}
                    author={book.author}
                    coverUrl={book.coverUrl}
                    externalCoverUrl={book.externalCoverUrl}
                    localCoverPath={book.localCoverPath}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300 font-bold uppercase tracking-wider inline-block mb-1">
                      Reading Now
                    </span>
                    <h4 className="font-editorial font-bold text-stone-900 dark:text-stone-100 text-sm line-clamp-1 group-hover:text-amber-800 transition-colors">
                      {book.title}
                    </h4>
                    <p className="text-xs text-stone-500 dark:text-stone-400 line-clamp-1">
                      {book.author}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  id={`btn-finish-now-${book.id}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpdateStatus(book.id, user, 'Finished');
                  }}
                  className="shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs active:scale-95 transition-all"
                  title="Mark as Finished (auto-timestamps today)"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Finish</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* SECTION: TO-READ & FINISHED LISTS */}
      <section className="space-y-4 pt-2">
        {/* Navigation Tabs */}
        <div className="flex items-center justify-between border-b border-stone-200 dark:border-stone-800 pb-2 flex-wrap gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              id="tab-to-read-list"
              onClick={() => setActiveTab('to-read')}
              className={`px-4 py-2 text-xs font-bold rounded-xl transition-colors flex items-center gap-2 ${
                activeTab === 'to-read'
                  ? 'bg-stone-900 text-white dark:bg-amber-700'
                  : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 hover:bg-stone-200'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>To-Read List ({toReadBooks.length})</span>
            </button>

            <button
              type="button"
              id="tab-finished-list"
              onClick={() => setActiveTab('finished')}
              className={`px-4 py-2 text-xs font-bold rounded-xl transition-colors flex items-center gap-2 ${
                activeTab === 'finished'
                  ? 'bg-stone-900 text-white dark:bg-amber-700'
                  : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 hover:bg-stone-200'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Finished Books ({finishedCount})</span>
            </button>
          </div>

          <span className="text-xs text-stone-500 font-medium">
            Showing {filteredList.length} books
          </span>
        </div>

        {/* Filter & Search Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="relative sm:col-span-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search title or author..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-800"
            />
          </div>

          <div>
            <select
              value={selectedLang}
              onChange={(e) => setSelectedLang(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-800"
            >
              <option value="all">All Languages ({languages.length})</option>
              {languages.map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
          </div>

          <div>
            <select
              value={selectedGenre}
              onChange={(e) => setSelectedGenre(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-800"
            >
              <option value="all">All Genres</option>
              {genres.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Book Cards Grid */}
        {filteredList.length === 0 ? (
          <div className="p-8 text-center bg-stone-50 dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800">
            <p className="text-sm font-semibold text-stone-700 dark:text-stone-300">
              No books match the selected filters.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedGenre('all');
                setSelectedLang('all');
              }}
              className="mt-2 text-xs font-semibold text-amber-800 dark:text-amber-400 underline"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
            {filteredList.map((book) => (
              <BookCard
                key={book.id}
                book={book}
                onSelect={onSelectBook}
                onUpdateStatus={onUpdateStatus}
                activeUserContext={user}
                viewMode="grid"
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
