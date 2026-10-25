import React, { useState, useMemo } from 'react';
import { Book, GroupByOption, SortByOption, ViewMode, ReadingStatus } from '../types';
import { BookCard } from './BookCard';
import {
  Search,
  SlidersHorizontal,
  LayoutGrid,
  List,
  Plus,
  Barcode,
  Layers,
  ArrowUpDown,
  BookOpen,
  Filter,
  X,
  Sparkles,
  FileSpreadsheet,
  Loader2,
} from 'lucide-react';

interface MasterLibraryProps {
  books: Book[];
  onSelectBook: (book: Book) => void;
  onUpdateStatus: (bookId: string, user: 'dima' | 'masha', newStatus: ReadingStatus) => void;
  onOpenQuickAdd: () => void;
  onOpenBarcodeScan: () => void;
  onOpenSettings?: (tab?: 'users' | 'change-pin' | 'guest-pin') => void;
  availableLanguages: string[];
  availableGenres: string[];
  isGuest?: boolean;
  authToken?: string;
}

export const MasterLibrary: React.FC<MasterLibraryProps> = ({
  books,
  onSelectBook,
  onUpdateStatus,
  onOpenQuickAdd,
  onOpenBarcodeScan,
  onOpenSettings,
  availableLanguages,
  availableGenres,
  isGuest = false,
  authToken = '',
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [isExporting, setIsExporting] = useState(false);

  // Handle Export CSV directly from server (same as Vinyl & Games export)
  const handleExportCsv = async () => {
    setIsExporting(true);
    try {
      const res = await fetch('/api/books/export-csv', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const blob = await res.blob();
        const today = new Date().toISOString().split('T')[0];
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `home_library_${today}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);
      }
    } catch (err) {
      console.error('Failed to export books CSV:', err);
    } finally {
      setIsExporting(false);
    }
  };

  // Primary sort by Author (Alphabetical) as requested in specification
  const [sortBy, setSortBy] = useState<SortByOption>('author_asc');
  const [groupBy, setGroupBy] = useState<GroupByOption>('none');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');

  // Filter states
  const [selectedLanguage, setSelectedLanguage] = useState<string>('all');
  const [selectedGenre, setSelectedGenre] = useState<string>('all');
  const [selectedDimaStatus, setSelectedDimaStatus] = useState<string>('all');
  const [selectedMashaStatus, setSelectedMashaStatus] = useState<string>('all');

  const [showFilterDrawer, setShowFilterDrawer] = useState(false);

  // Statistics for top banner
  const stats = useMemo(() => {
    const totalBooks = books.length;
    const dimaReading = books.filter((b) => b.dimaStatus === 'Reading Now').length;
    const mashaReading = books.filter((b) => b.mashaStatus === 'Reading Now').length;
    const readingNow = dimaReading + mashaReading;

    return {
      totalBooks,
      readingNow,
      dimaReading,
      mashaReading,
    };
  }, [books]);

  // Filter & Sort Logic
  const filteredAndSortedBooks = useMemo(() => {
    let result = books.filter((book) => {
      // Search
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTitle = book.title.toLowerCase().includes(q);
        const matchesAuthor = book.author.toLowerCase().includes(q);
        if (!matchesTitle && !matchesAuthor) return false;
      }

      // Language filter (rule: if empty, defaults to Russian)
      if (selectedLanguage !== 'all') {
        const bookLang = book.language || 'Russian';
        if (bookLang !== selectedLanguage) return false;
      }

      // Genre filter
      if (selectedGenre !== 'all') {
        if (selectedGenre === '__uncategorized__') {
          if (book.genre) return false;
        } else if (book.genre !== selectedGenre) {
          return false;
        }
      }

      // Dima status filter (Owner only)
      if (!isGuest && selectedDimaStatus !== 'all' && book.dimaStatus !== selectedDimaStatus) {
        return false;
      }

      // Masha status filter (Owner only)
      if (!isGuest && selectedMashaStatus !== 'all' && book.mashaStatus !== selectedMashaStatus) {
        return false;
      }

      return true;
    });

    // Primary Sorting
    result.sort((a, b) => {
      if (sortBy === 'author_asc') {
        return a.author.localeCompare(b.author, 'ru', { sensitivity: 'base' });
      }
      if (sortBy === 'author_desc') {
        return b.author.localeCompare(a.author, 'ru', { sensitivity: 'base' });
      }
      if (sortBy === 'title_asc') {
        return a.title.localeCompare(b.title, 'ru', { sensitivity: 'base' });
      }
      if (sortBy === 'title_desc') {
        return b.title.localeCompare(a.title, 'ru', { sensitivity: 'base' });
      }
      if (sortBy === 'recent') {
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      return 0;
    });

    return result;
  }, [
    books,
    searchQuery,
    selectedLanguage,
    selectedGenre,
    selectedDimaStatus,
    selectedMashaStatus,
    sortBy,
    isGuest,
  ]);

  // Grouping logic (by Language or Genre)
  const groupedSections = useMemo(() => {
    if (groupBy === 'none') {
      return null;
    }

    const map = new Map<string, Book[]>();

    filteredAndSortedBooks.forEach((book) => {
      let key = 'Other';
      if (groupBy === 'language') {
        key = book.language || 'Russian';
      } else if (groupBy === 'genre') {
        key = book.genre || 'Uncategorized';
      } else if (groupBy === 'author') {
        // Group by first letter of author
        key = book.author.charAt(0).toUpperCase() || '#';
      }

      if (!map.has(key)) {
        map.set(key, []);
      }
      map.get(key)!.push(book);
    });

    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b, 'ru'));
  }, [filteredAndSortedBooks, groupBy]);

  const hasActiveFilters =
    selectedLanguage !== 'all' ||
    selectedGenre !== 'all' ||
    (!isGuest && (selectedDimaStatus !== 'all' || selectedMashaStatus !== 'all'));

  const clearFilters = () => {
    setSelectedLanguage('all');
    setSelectedGenre('all');
    setSelectedDimaStatus('all');
    setSelectedMashaStatus('all');
    setSearchQuery('');
  };

  return (
    <div id="master-library-view" className="space-y-6 pb-24">
      {/* 1. Header Banner styled matching Vinyl Records */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-stone-900 via-stone-900 to-amber-950/80 text-white p-6 sm:p-8 shadow-xl border border-stone-800">
        {/* Background stylized circular graphic */}
        <div className="absolute -right-16 -top-16 w-64 h-64 rounded-full border-8 border-stone-800/40 pointer-events-none opacity-40 flex items-center justify-center">
          <div className="w-48 h-48 rounded-full border-4 border-stone-700/30 flex items-center justify-center">
            <div className="w-24 h-24 rounded-full bg-amber-800/30" />
          </div>
        </div>

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <h1 className="font-editorial text-3xl sm:text-4xl font-black tracking-tight text-white">
              Books
            </h1>
            <p className="text-sm text-stone-300 max-w-xl">
              Family collection of physical books.
            </p>
          </div>

          {/* Quick Actions in Banner (Owner Only) */}
          {!isGuest && (
            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                type="button"
                id="btn-library-export-csv"
                onClick={handleExportCsv}
                disabled={isExporting}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-stone-800/90 hover:bg-stone-750 text-stone-200 text-xs font-bold border border-stone-700 transition-colors shadow-sm cursor-pointer disabled:opacity-50 active:scale-95"
                title="Export complete books library to CSV"
              >
                {isExporting ? (
                  <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                ) : (
                  <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                )}
                <span>Export CSV</span>
              </button>

              <button
                type="button"
                id="btn-scan-isbn-header"
                onClick={onOpenBarcodeScan}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-stone-800/90 hover:bg-stone-750 text-stone-200 text-xs font-bold border border-stone-700 transition-colors shadow-sm cursor-pointer active:scale-95"
                title="Scan physical book barcode with phone camera"
              >
                <Barcode className="w-4 h-4 text-amber-400" />
                <span>Scan ISBN</span>
              </button>

              <button
                type="button"
                id="btn-quick-add-header"
                onClick={onOpenQuickAdd}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold shadow-lg transition-transform active:scale-95 cursor-pointer"
                title="Quick Add: only Title and Author needed"
              >
                <Plus className="w-4 h-4" />
                <span>Add Book</span>
              </button>
            </div>
          )}
        </div>

        {/* Metric Summary Cards: Currently Reading hidden for Guests */}
        <div className={`grid ${isGuest ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'} gap-3.5 mt-6 pt-6 border-t border-stone-800/80`}>
          {/* Collection Size */}
          <div className="p-4 rounded-2xl bg-stone-950/60 backdrop-blur-md border border-stone-800/70">
            <div className="flex items-center justify-between text-xs font-semibold text-stone-400 uppercase tracking-wider mb-1">
              <span>Collection Size</span>
              <Layers className="w-4 h-4 text-amber-500" />
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              {stats.totalBooks} <span className="text-sm font-normal text-stone-400">Books</span>
            </div>
            <p className="text-[11px] text-stone-400 mt-1">
              Total physical books cataloged
            </p>
          </div>

          {/* Currently Reading (Owner Only) */}
          {!isGuest && (
            <div className="p-4 rounded-2xl bg-stone-950/60 backdrop-blur-md border border-stone-800/70">
              <div className="flex items-center justify-between text-xs font-semibold text-amber-400/90 uppercase tracking-wider mb-1">
                <span>Currently Reading</span>
                <BookOpen className="w-4 h-4 text-amber-400" />
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                {stats.readingNow} <span className="text-sm font-normal text-stone-400">Active</span>
              </div>
              <p className="text-[11px] text-stone-400 mt-1">
                {stats.dimaReading} Dima · {stats.mashaReading} Masha reading now
              </p>
            </div>
          )}
        </div>
      </div>

      {/* 2. Search, Filter, Sort Controls matching Vinyl view */}
      <div className="bg-white dark:bg-stone-900 rounded-2xl p-4 shadow-sm border border-stone-200 dark:border-stone-800 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {/* Search Bar */}
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400" />
            <input
              id="library-search-input"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by title or author..."
              className="w-full pl-10 pr-9 py-2.5 text-sm bg-stone-50 dark:bg-stone-800/80 border border-stone-200 dark:border-stone-700 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none text-stone-900 dark:text-stone-100 placeholder:text-stone-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-600 dark:hover:text-stone-200"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Controls: Sorting, Grouping, Filter drawer, View mode, count badge */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-500 dark:text-stone-400">
              <ArrowUpDown className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sort:</span>
            </div>

            <select
              id="select-sort-by"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortByOption)}
              className="px-3 py-2 text-xs font-bold rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-800 dark:text-stone-200 focus:ring-2 focus:ring-amber-500 outline-none cursor-pointer"
            >
              <option value="author_asc">Author (A → Z)</option>
              <option value="author_desc">Author (Z → A)</option>
              <option value="title_asc">Title (A → Z)</option>
              <option value="title_desc">Title (Z → A)</option>
              <option value="recent">Recently Added</option>
            </select>

            {/* Grouping Control */}
            <div className="flex items-center gap-1.5 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl px-2.5 py-1.5 text-xs">
              <Layers className="w-3.5 h-3.5 text-stone-500" />
              <span className="text-stone-500 font-medium hidden sm:inline">Group:</span>
              <select
                id="select-group-by"
                value={groupBy}
                onChange={(e) => setGroupBy(e.target.value as GroupByOption)}
                className="bg-transparent text-stone-800 dark:text-stone-200 font-bold focus:outline-none cursor-pointer text-xs"
              >
                <option value="none">None</option>
                <option value="language">Language</option>
                <option value="genre">Genre</option>
                <option value="author">Author</option>
              </select>
            </div>

            {/* Filter Toggle Button */}
            <button
              type="button"
              id="btn-toggle-filters"
              onClick={() => setShowFilterDrawer(!showFilterDrawer)}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-xl border font-bold transition-colors cursor-pointer ${
                hasActiveFilters
                  ? 'bg-amber-100 dark:bg-amber-950/60 border-amber-300 text-amber-900 dark:text-amber-300'
                  : 'bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100'
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              <span>Filters</span>
              {hasActiveFilters && (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-600" />
              )}
            </button>

            {/* View Mode Toggle: Grid vs List */}
            <div className="flex items-center p-0.5 bg-stone-100 dark:bg-stone-800 rounded-xl border border-stone-200 dark:border-stone-700">
              <button
                type="button"
                id="btn-view-grid"
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  viewMode === 'grid'
                    ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-white shadow-2xs'
                    : 'text-stone-500 hover:text-stone-800'
                }`}
                title="Gallery View"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                type="button"
                id="btn-view-list"
                onClick={() => setViewMode('list')}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-white shadow-2xs'
                    : 'text-stone-500 hover:text-stone-800'
                }`}
                title="List View"
              >
                <List className="w-4 h-4" />
              </button>
            </div>

            {/* Total Matching Count Pill */}
            <span className="text-xs font-semibold px-2.5 py-1.5 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400">
              {filteredAndSortedBooks.length}
            </span>
          </div>
        </div>

        {/* Collapsible Filter Bar */}
        {showFilterDrawer && (
          <div className={`pt-3 border-t border-stone-100 dark:border-stone-800 grid ${isGuest ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'} gap-2.5 animate-in fade-in`}>
            {/* Language filter */}
            <div>
              <label htmlFor="filter-language" className="block text-[10px] font-bold text-stone-500 uppercase tracking-wider mb-1">
                Language
              </label>
              <select
                id="filter-language"
                value={selectedLanguage}
                onChange={(e) => setSelectedLanguage(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg"
              >
                <option value="all">All Languages</option>
                {availableLanguages.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </div>

            {/* Genre filter */}
            <div>
              <label htmlFor="filter-genre" className="block text-[10px] font-bold text-stone-500 uppercase tracking-wider mb-1">
                Genre
              </label>
              <select
                id="filter-genre"
                value={selectedGenre}
                onChange={(e) => setSelectedGenre(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg"
              >
                <option value="all">All Genres</option>
                {availableGenres.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
                <option value="__uncategorized__">Uncategorized</option>
              </select>
            </div>

            {/* Dima status filter (Owner Only) */}
            {!isGuest && (
              <div>
                <label htmlFor="filter-dima-status" className="block text-[10px] font-bold text-amber-700 uppercase tracking-wider mb-1">
                  Dima Status
                </label>
                <select
                  id="filter-dima-status"
                  value={selectedDimaStatus}
                  onChange={(e) => setSelectedDimaStatus(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg"
                >
                  <option value="all">Any Status</option>
                  <option value="Not Read">Not Read</option>
                  <option value="Reading Now">Reading Now</option>
                  <option value="Finished">Finished</option>
                </select>
              </div>
            )}

            {/* Masha status filter (Owner Only) */}
            {!isGuest && (
              <div>
                <label htmlFor="filter-masha-status" className="block text-[10px] font-bold text-rose-700 uppercase tracking-wider mb-1">
                  Masha Status
                </label>
                <select
                  id="filter-masha-status"
                  value={selectedMashaStatus}
                  onChange={(e) => setSelectedMashaStatus(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg"
                >
                  <option value="all">Any Status</option>
                  <option value="Not Read">Not Read</option>
                  <option value="Reading Now">Reading Now</option>
                  <option value="Finished">Finished</option>
                </select>
              </div>
            )}

            {hasActiveFilters && (
              <div className={`${isGuest ? 'col-span-2' : 'col-span-2 sm:col-span-4'} flex justify-end`}>
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-xs text-rose-600 hover:text-rose-800 font-semibold underline cursor-pointer"
                >
                  Clear all filters
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Results Header */}
      <div className="flex items-center justify-between text-xs text-stone-500 font-medium px-1">
        <span>Showing {filteredAndSortedBooks.length} of {books.length} books</span>
        {searchQuery && (
          <span>Filter: &ldquo;{searchQuery}&rdquo;</span>
        )}
      </div>

      {/* Books Content */}
      {filteredAndSortedBooks.length === 0 ? (
        <div className="p-12 text-center bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800">
          <BookOpen className="w-10 h-10 text-stone-300 dark:text-stone-700 mx-auto mb-3" />
          <h3 className="font-editorial text-lg font-bold text-stone-800 dark:text-stone-200">
            No books found
          </h3>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 max-w-sm mx-auto">
            Try adjusting your search query or reset your active filters.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="mt-3 px-4 py-2 text-xs font-bold text-white bg-stone-900 rounded-lg"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : groupedSections ? (
        /* Grouped View (Language or Genre) */
        <div className="space-y-8">
          {groupedSections.map(([groupName, groupBooks]) => (
            <div key={groupName} className="space-y-3">
              <div className="flex items-center gap-2 border-b border-stone-200 dark:border-stone-800 pb-2">
                <h3 className="font-editorial text-xl font-bold text-stone-900 dark:text-stone-100">
                  {groupName}
                </h3>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400">
                  {groupBooks.length}
                </span>
              </div>

              {viewMode === 'grid' ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
                  {groupBooks.map((book) => (
                    <BookCard
                      key={book.id}
                      book={book}
                      onSelect={onSelectBook}
                      onUpdateStatus={onUpdateStatus}
                      activeUserContext="all"
                      viewMode="grid"
                      isGuest={isGuest}
                    />
                  ))}
                </div>
              ) : (
                <div className="space-y-2">
                  {groupBooks.map((book) => (
                    <BookCard
                      key={book.id}
                      book={book}
                      onSelect={onSelectBook}
                      onUpdateStatus={onUpdateStatus}
                      activeUserContext="all"
                      viewMode="list"
                      isGuest={isGuest}
                    />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        /* Flat Ungrouped View */
        viewMode === 'grid' ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
            {filteredAndSortedBooks.map((book) => (
              <BookCard
                key={book.id}
                book={book}
                onSelect={onSelectBook}
                onUpdateStatus={onUpdateStatus}
                activeUserContext="all"
                viewMode="grid"
                isGuest={isGuest}
              />
            ))}
          </div>
        ) : (
          <div className="space-y-2">
            {filteredAndSortedBooks.map((book) => (
              <BookCard
                key={book.id}
                book={book}
                onSelect={onSelectBook}
                onUpdateStatus={onUpdateStatus}
                activeUserContext="all"
                viewMode="list"
                isGuest={isGuest}
              />
            ))}
          </div>
        )
      )}
    </div>
  );
};
