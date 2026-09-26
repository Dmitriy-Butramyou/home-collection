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
} from 'lucide-react';

interface MasterLibraryProps {
  books: Book[];
  onSelectBook: (book: Book) => void;
  onUpdateStatus: (bookId: string, user: 'dima' | 'masha', newStatus: ReadingStatus) => void;
  onOpenQuickAdd: () => void;
  onOpenBarcodeScan: () => void;
  onOpenSettings?: (tab?: 'users' | 'export' | 'change-pin' | 'add-user') => void;
  availableLanguages: string[];
  availableGenres: string[];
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
}) => {
  const [searchQuery, setSearchQuery] = useState('');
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

      // Dima status filter
      if (selectedDimaStatus !== 'all' && book.dimaStatus !== selectedDimaStatus) {
        return false;
      }

      // Masha status filter
      if (selectedMashaStatus !== 'all' && book.mashaStatus !== selectedMashaStatus) {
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
    selectedDimaStatus !== 'all' ||
    selectedMashaStatus !== 'all';

  const clearFilters = () => {
    setSelectedLanguage('all');
    setSelectedGenre('all');
    setSelectedDimaStatus('all');
    setSelectedMashaStatus('all');
    setSearchQuery('');
  };

  return (
    <div id="master-library-view" className="space-y-5 pb-24">
      {/* Top Action & Search Bar */}
      <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/90 dark:border-stone-800 p-4 shadow-sm space-y-3">
        {/* Title and Quick Add Buttons */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h1 className="font-editorial text-2xl sm:text-3xl font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
              <span>Master Library</span>
              <span className="text-xs font-sans font-semibold px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 border border-stone-200 dark:border-stone-700">
                {books.length} books
              </span>
            </h1>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
              Personal collection of physical books shared by Dima & Masha
            </p>
          </div>

          <div className="flex items-center gap-2">
            {onOpenSettings && (
              <button
                type="button"
                id="btn-library-export-csv"
                onClick={() => onOpenSettings('export')}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700 transition-colors shadow-2xs cursor-pointer active:scale-95"
                title="Get current data from DB and export as CSV (Settings)"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span className="hidden sm:inline">Export CSV</span>
              </button>
            )}

            <button
              type="button"
              id="btn-scan-isbn-header"
              onClick={onOpenBarcodeScan}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 border border-stone-200 dark:border-stone-700 transition-colors shadow-2xs cursor-pointer active:scale-95"
              title="Scan physical book barcode with phone camera"
            >
              <Barcode className="w-4 h-4" />
              <span className="hidden sm:inline">Scan ISBN</span>
            </button>

            <button
              type="button"
              id="btn-quick-add-header"
              onClick={onOpenQuickAdd}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl bg-stone-900 hover:bg-stone-800 text-white dark:bg-amber-700 dark:hover:bg-amber-600 transition-colors shadow-sm cursor-pointer active:scale-95"
              title="Quick Add: only Title and Author needed"
            >
              <Plus className="w-4 h-4" />
              <span>Quick Add</span>
            </button>
          </div>
        </div>

        {/* High-Performance Search Bar */}
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400" />
          <input
            id="library-search-input"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by Book Title or Author..."
            className="w-full pl-10 pr-9 py-2.5 text-sm bg-stone-50 dark:bg-stone-800/80 border border-stone-200 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-amber-800 transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700 rounded-md"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Controls: Sorting, Grouping, View Mode, Filters */}
        <div className="flex items-center justify-between gap-2 pt-1 flex-wrap text-xs">
          {/* Grouping & Sorting Controls */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Sorting Dropdown (Primary Author Alphabetical) */}
            <div className="flex items-center gap-1.5 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg px-2.5 py-1.5">
              <ArrowUpDown className="w-3.5 h-3.5 text-stone-500" />
              <span className="text-stone-500 font-medium">Sort:</span>
              <select
                id="select-sort-by"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortByOption)}
                className="bg-transparent text-stone-800 dark:text-stone-200 font-semibold focus:outline-none cursor-pointer"
              >
                <option value="author_asc">Author (A-Z) - Primary</option>
                <option value="author_desc">Author (Z-A)</option>
                <option value="title_asc">Title (A-Z)</option>
                <option value="title_desc">Title (Z-A)</option>
                <option value="recent">Recently Added</option>
              </select>
            </div>

            {/* Grouping Control (by Language or Genre) */}
            <div className="flex items-center gap-1.5 bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg px-2.5 py-1.5">
              <Layers className="w-3.5 h-3.5 text-stone-500" />
              <span className="text-stone-500 font-medium">Group:</span>
              <select
                id="select-group-by"
                value={groupBy}
                onChange={(e) => setGroupBy(e.target.value as GroupByOption)}
                className="bg-transparent text-stone-800 dark:text-stone-200 font-semibold focus:outline-none cursor-pointer"
              >
                <option value="none">None</option>
                <option value="language">Language</option>
                <option value="genre">Genre</option>
                <option value="author">Author Letter</option>
              </select>
            </div>

            {/* Filter Toggle Button */}
            <button
              type="button"
              id="btn-toggle-filters"
              onClick={() => setShowFilterDrawer(!showFilterDrawer)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-semibold transition-colors cursor-pointer ${
                hasActiveFilters
                  ? 'bg-amber-100 dark:bg-amber-950/60 border-amber-300 text-amber-900 dark:text-amber-300'
                  : 'bg-stone-50 dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100'
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              <span>Filters</span>
              {hasActiveFilters && (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-600" />
              )}
            </button>
          </div>

          {/* View Mode Toggle: Grid vs List */}
          <div className="flex items-center p-0.5 bg-stone-100 dark:bg-stone-800 rounded-lg border border-stone-200 dark:border-stone-700">
            <button
              type="button"
              id="btn-view-grid"
              onClick={() => setViewMode('grid')}
              className={`p-1.5 rounded-md transition-colors ${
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
              className={`p-1.5 rounded-md transition-colors ${
                viewMode === 'list'
                  ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-white shadow-2xs'
                  : 'text-stone-500 hover:text-stone-800'
              }`}
              title="List View"
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Collapsible Filter Bar */}
        {showFilterDrawer && (
          <div className="pt-3 border-t border-stone-100 dark:border-stone-800 grid grid-cols-2 sm:grid-cols-4 gap-2.5 animate-in fade-in">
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

            {/* Dima status filter */}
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

            {/* Masha status filter */}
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

            {hasActiveFilters && (
              <div className="col-span-2 sm:col-span-4 flex justify-end">
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-xs text-rose-600 hover:text-rose-800 font-semibold underline"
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
              />
            ))}
          </div>
        )
      )}
    </div>
  );
};
