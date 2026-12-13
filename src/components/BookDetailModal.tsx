import React, { useState, useEffect } from 'react';
import { Book, ReadingStatus } from '../types';
import { BookCover } from './BookCover';
import { SuggestiveInput } from './SuggestiveInput';
import { compressImageFileToDataUrl } from '../lib/imageUpload';
import {
  X,
  Trash2,
  Calendar,
  Save,
  Search,
  Loader2,
  Upload,
  BookOpen,
  Edit3,
  Sparkles,
  FileText,
} from 'lucide-react';

interface BookDetailModalProps {
  book: Book | null;
  onClose: () => void;
  onSave: (updated: Book) => void;
  onDelete: (id: string) => void;
  availableLanguages: string[];
  availableGenres: string[];
  authToken?: string;
  isGuest?: boolean;
}

const readingStatuses: ReadingStatus[] = ['Not Read', 'Reading Now', 'Finished'];

export const BookDetailModal: React.FC<BookDetailModalProps> = ({
  book,
  onClose,
  onSave,
  onDelete,
  availableLanguages,
  availableGenres,
  authToken,
  isGuest = false,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [title, setTitle] = useState(book?.title || '');
  const [author, setAuthor] = useState(book?.author || '');
  const [language, setLanguage] = useState(book?.language || 'Russian');
  const [genre, setGenre] = useState(book?.genre || '');
  const [coverUrl, setCoverUrl] = useState(book?.coverUrl || '');
  const [description, setDescription] = useState(book?.description || '');
  const [dimaStatus, setDimaStatus] = useState<ReadingStatus>(book?.dimaStatus || 'Not Read');
  const [mashaStatus, setMashaStatus] = useState<ReadingStatus>(book?.mashaStatus || 'Not Read');
  const [dimaDateFinished, setDimaDateFinished] = useState(book?.dimaDateFinished || '');
  const [mashaDateFinished, setMashaDateFinished] = useState(book?.mashaDateFinished || '');
  const [isbn, setIsbn] = useState(book?.isbn || '');
  const [notes, setNotes] = useState(book?.notes || '');

  const [isSearchingCover, setIsSearchingCover] = useState(false);
  const [searchMsg, setSearchMsg] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // Sync state whenever selected book changes
  useEffect(() => {
    if (book) {
      setTitle(book.title || '');
      setAuthor(book.author || '');
      setLanguage(book.language || 'Russian');
      setGenre(book.genre || '');
      setCoverUrl(book.coverUrl || '');
      setDescription(book.description || '');
      setDimaStatus(book.dimaStatus || 'Not Read');
      setMashaStatus(book.mashaStatus || 'Not Read');
      setDimaDateFinished(book.dimaDateFinished || '');
      setMashaDateFinished(book.mashaDateFinished || '');
      setIsbn(book.isbn || '');
      setNotes(book.notes || '');
      setShowDeleteConfirm(false);
      setIsEditing(false); // Always open in view mode first, like vinyl modal
    }
  }, [book]);

  const getToday = () => new Date().toISOString().split('T')[0];

  const handleDimaStatusChange = (status: ReadingStatus) => {
    setDimaStatus(status);
    if (status === 'Finished' && !dimaDateFinished) {
      setDimaDateFinished(getToday());
    } else if (status !== 'Finished') {
      setDimaDateFinished('');
    }
  };

  const handleMashaStatusChange = (status: ReadingStatus) => {
    setMashaStatus(status);
    if (status === 'Finished' && !mashaDateFinished) {
      setMashaDateFinished(getToday());
    } else if (status !== 'Finished') {
      setMashaDateFinished('');
    }
  };

  const handleFetchCoverOnline = async () => {
    setIsSearchingCover(true);
    setSearchMsg('Searching libraries & book databases...');
    try {
      const token =
        authToken ||
        sessionStorage.getItem('home_library_auth_token') ||
        localStorage.getItem('home_library_auth_token');
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const res = await fetch('/api/lookup-cover', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: title.trim(),
          author: author.trim(),
          isbn: isbn.trim(),
        }),
      });

      const data = await res.json();
      if (data.coverUrl) {
        setCoverUrl(data.coverUrl);
        setSearchMsg('Cover found!');
      } else {
        setSearchMsg('No cover found online. You can upload a photo.');
      }
    } catch {
      setSearchMsg('Search failed. Check connection.');
    } finally {
      setIsSearchingCover(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFileToDataUrl(file);
      setCoverUrl(compressed);
      setSearchMsg('Cover image optimized & uploaded!');
    } catch (err: any) {
      setSearchMsg(err?.message || 'Could not process selected image.');
    }
  };

  const handleCancelEdit = () => {
    if (book) {
      setTitle(book.title || '');
      setAuthor(book.author || '');
      setLanguage(book.language || 'Russian');
      setGenre(book.genre || '');
      setCoverUrl(book.coverUrl || '');
      setDescription(book.description || '');
      setDimaStatus(book.dimaStatus || 'Not Read');
      setMashaStatus(book.mashaStatus || 'Not Read');
      setDimaDateFinished(book.dimaDateFinished || '');
      setMashaDateFinished(book.mashaDateFinished || '');
      setIsbn(book.isbn || '');
      setNotes(book.notes || '');
    }
    setIsEditing(false);
  };

  const handleSave = () => {
    if (!book || !title.trim() || !author.trim()) return;
    const finalLanguage = language.trim() ? language.trim() : 'Russian';

    const updated: Book = {
      ...book,
      title: title.trim(),
      author: author.trim(),
      language: finalLanguage,
      genre: genre.trim(),
      coverUrl: coverUrl.trim(),
      description: description.trim(),
      dimaStatus,
      mashaStatus,
      dimaDateFinished: dimaStatus === 'Finished' ? (dimaDateFinished || getToday()) : undefined,
      mashaDateFinished: mashaStatus === 'Finished' ? (mashaDateFinished || getToday()) : undefined,
      isbn: isbn.trim(),
      notes: notes.trim(),
      updatedAt: new Date().toISOString(),
    };
    onSave(updated);
    setIsEditing(false);
  };

  if (!book) return null;

  return (
    <div
      id="book-detail-modal-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto"
      onClick={onClose}
    >
      <div
        id="book-detail-modal-card"
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-3xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col animate-in fade-in zoom-in-95 duration-200"
      >
        {/* Top bar with Close & Edit buttons (matches VinylDetailModal) */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-stone-100 dark:border-stone-800 bg-stone-50/50 dark:bg-stone-900/50">
          <div className="flex items-center gap-2 text-xs font-semibold text-stone-500 uppercase tracking-wider">
            <BookOpen className="w-4 h-4 text-amber-700 dark:text-amber-500" />
            <span>Book Details</span>
          </div>

          <div className="flex items-center gap-2">
            {!isEditing && !isGuest && (
              <button
                type="button"
                id="btn-edit-book-detail"
                onClick={() => setIsEditing(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-stone-700 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-800 transition-colors cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
            )}

            <button
              type="button"
              id="btn-close-book-detail"
              onClick={onClose}
              className="p-2 rounded-xl text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Modal Content */}
        <div className="overflow-y-auto p-6 flex-1">
          {!isEditing || isGuest ? (
            /* VIEW MODE (Default on open) */
            <div className="flex flex-col md:flex-row gap-6 items-center md:items-start">
              {/* Left Column: Book Cover Display */}
              <div className="flex flex-col items-center shrink-0 w-52 sm:w-60">
                <div className="w-full aspect-[2/3] rounded-2xl overflow-hidden shadow-2xl ring-1 ring-black/10 dark:ring-white/10 relative group bg-stone-100 dark:bg-stone-800 flex items-center justify-center">
                  <BookCover
                    title={book.title}
                    author={book.author}
                    coverUrl={book.coverUrl}
                    externalCoverUrl={book.externalCoverUrl}
                    localCoverPath={book.localCoverPath}
                    size="xl"
                    className="w-full h-full object-cover"
                  />
                </div>

                {/* Auto Cover Re-fetch Action if no image (Owner Only) */}
                {!book.coverUrl && !isGuest && (
                  <button
                    type="button"
                    onClick={async () => {
                      setIsEditing(true);
                      await handleFetchCoverOnline();
                    }}
                    className="flex items-center justify-center gap-1.5 w-full mt-3 py-2 px-3 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-xs font-bold text-stone-800 dark:text-stone-200 transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    <span>Search Cover Online</span>
                  </button>
                )}
              </div>

              {/* Right Column: Metadata & Reading Information */}
              <div className="flex-1 flex flex-col justify-between w-full space-y-5">
                <div>
                  <h2 className="font-editorial text-2xl sm:text-3xl font-extrabold text-stone-900 dark:text-white leading-tight">
                    {book.title}
                  </h2>
                  <p className="text-base sm:text-lg font-bold text-amber-800 dark:text-amber-400 mt-1">
                    {book.author}
                  </p>

                  {/* Badges / Chips */}
                  <div className="flex items-center gap-2 flex-wrap mt-3">
                    {book.language && (
                      <span className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-700">
                        {book.language}
                      </span>
                    )}
                    {book.genre && (
                      <span className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800">
                        {book.genre}
                      </span>
                    )}
                    {book.isbn && (
                      <span className="px-2.5 py-1 text-xs font-mono rounded-lg bg-stone-100 dark:bg-stone-800 text-stone-500 border border-stone-200 dark:border-stone-700">
                        ISBN: {book.isbn}
                      </span>
                    )}
                  </div>
                </div>

                {/* Reader Status Cards (Dima & Masha) - COMPLETELY REMOVED FOR GUEST */}
                {!isGuest && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Dima Status Card */}
                    <div
                      className={`p-3.5 rounded-2xl border flex items-center gap-3 ${
                        book.dimaStatus === 'Finished'
                          ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200/70 dark:border-emerald-900/50'
                          : book.dimaStatus === 'Reading Now'
                          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200/70 dark:border-amber-900/50'
                          : 'bg-stone-100 dark:bg-stone-800/60 border-stone-200 dark:border-stone-700'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-xl bg-amber-800 text-white flex items-center justify-center font-bold text-sm shrink-0">
                        D
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold text-stone-500 uppercase tracking-wider">
                          Dima
                        </p>
                        <p className="text-sm font-extrabold text-stone-900 dark:text-stone-100 truncate">
                          {book.dimaStatus || 'Not Read'}
                        </p>
                        {book.dimaStatus === 'Finished' && book.dimaDateFinished && (
                          <p className="text-[10px] text-stone-400 mt-0.5">
                            Finished: {book.dimaDateFinished}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Masha Status Card */}
                    <div
                      className={`p-3.5 rounded-2xl border flex items-center gap-3 ${
                        book.mashaStatus === 'Finished'
                          ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200/70 dark:border-emerald-900/50'
                          : book.mashaStatus === 'Reading Now'
                          ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200/70 dark:border-amber-900/50'
                          : 'bg-stone-100 dark:bg-stone-800/60 border-stone-200 dark:border-stone-700'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-xl bg-rose-700 text-white flex items-center justify-center font-bold text-sm shrink-0">
                        M
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold text-stone-500 uppercase tracking-wider">
                          Masha
                        </p>
                        <p className="text-sm font-extrabold text-stone-900 dark:text-stone-100 truncate">
                          {book.mashaStatus || 'Not Read'}
                        </p>
                        {book.mashaStatus === 'Finished' && book.mashaDateFinished && (
                          <p className="text-[10px] text-stone-400 mt-0.5">
                            Finished: {book.mashaDateFinished}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Book Description */}
                {book.description ? (
                  <div className="p-4 rounded-2xl bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-900/40 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-300 uppercase tracking-wider">
                      <FileText className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
                      <span>Description</span>
                    </div>
                    <p className="text-xs sm:text-sm text-stone-700 dark:text-stone-300 whitespace-pre-wrap leading-relaxed">
                      {book.description}
                    </p>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-2xl bg-stone-50/60 dark:bg-stone-800/30 border border-dashed border-stone-200 dark:border-stone-700/80 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs text-stone-400 dark:text-stone-500">
                      <FileText className="w-3.5 h-3.5" />
                      <span>No description added yet</span>
                    </div>
                    {!isGuest && (
                      <button
                        type="button"
                        onClick={() => setIsEditing(true)}
                        className="text-xs text-amber-700 dark:text-amber-400 hover:text-amber-800 dark:hover:text-amber-300 font-semibold cursor-pointer"
                      >
                        + Add Description
                      </button>
                    )}
                  </div>
                )}

                {/* Personal Notes (if present) */}
                {book.notes && (
                  <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-stone-800/50 border border-stone-200 dark:border-stone-700">
                    <p className="text-[11px] font-bold text-stone-500 uppercase tracking-wider mb-1">
                      Personal Notes
                    </p>
                    <p className="text-xs text-stone-700 dark:text-stone-300 whitespace-pre-wrap leading-relaxed">
                      {book.notes}
                    </p>
                  </div>
                )}

                {/* Delete Record Area (Owner Only) */}
                {!isGuest && (
                  <div className="pt-4 border-t border-stone-100 dark:border-stone-800 flex justify-end items-center">
                    {showDeleteConfirm ? (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-rose-600 dark:text-rose-400 font-medium">Delete book?</span>
                        <button
                          type="button"
                          id="btn-confirm-delete-book"
                          onClick={() => {
                            onDelete(book.id);
                            onClose();
                          }}
                          className="px-3 py-1.5 text-xs font-bold bg-rose-600 text-white rounded-xl hover:bg-rose-700 cursor-pointer shadow-xs"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowDeleteConfirm(false)}
                          className="px-2.5 py-1.5 text-xs font-semibold text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        id="btn-delete-book"
                        onClick={() => setShowDeleteConfirm(true)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Book</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* EDIT MODE */
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSave();
              }}
              className="space-y-5"
            >
              {/* Top Section: Cover + Basic Info */}
              <div className="flex flex-col sm:flex-row gap-5">
                <div className="flex flex-col items-center sm:items-start shrink-0 w-36">
                  <div className="w-28 h-40 rounded-xl overflow-hidden shadow-md border border-stone-300 dark:border-stone-700 bg-stone-100 dark:bg-stone-800 flex items-center justify-center">
                    <BookCover
                      title={title || 'Book Title'}
                      author={author || 'Author'}
                      coverUrl={coverUrl}
                      className="w-full h-full object-cover"
                    />
                  </div>

                  {/* Cover actions */}
                  <div className="mt-2.5 flex flex-col gap-1.5 w-full">
                    <button
                      type="button"
                      id="btn-fetch-cover-online"
                      onClick={handleFetchCoverOnline}
                      disabled={isSearchingCover}
                      className="w-full flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 transition-colors border border-stone-200 dark:border-stone-700 cursor-pointer disabled:opacity-50"
                    >
                      {isSearchingCover ? (
                        <Loader2 className="w-3 h-3 animate-spin text-amber-700" />
                      ) : (
                        <Search className="w-3 h-3" />
                      )}
                      <span>{isSearchingCover ? 'Searching...' : 'Find Online'}</span>
                    </button>

                    <label
                      htmlFor="cover-file-input"
                      className="w-full flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-bold bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 rounded-lg transition-colors border border-stone-200 dark:border-stone-700 cursor-pointer"
                    >
                      <Upload className="w-3 h-3" />
                      <span>Upload Photo</span>
                      <input
                        id="cover-file-input"
                        type="file"
                        accept="image/*"
                        onChange={handleFileUpload}
                        className="hidden"
                      />
                    </label>
                  </div>

                  {searchMsg && (
                    <p className="text-[10px] text-amber-700 dark:text-amber-400 mt-1 text-center sm:text-left">
                      {searchMsg}
                    </p>
                  )}
                </div>

                {/* Title & Author Inputs */}
                <div className="flex-1 space-y-3">
                  <div>
                    <label htmlFor="detail-title" className="block text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-1">
                      Title <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="detail-title"
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-500 font-editorial font-bold text-base"
                      required
                    />
                  </div>

                  <div>
                    <label htmlFor="detail-author" className="block text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-1">
                      Author <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="detail-author"
                      type="text"
                      value={author}
                      onChange={(e) => setAuthor(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                      required
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <SuggestiveInput
                      id="detail-language"
                      label="Language"
                      value={language}
                      onChange={setLanguage}
                      options={availableLanguages}
                      placeholder="Russian, English, etc."
                    />

                    <SuggestiveInput
                      id="detail-genre"
                      label="Genre"
                      value={genre}
                      onChange={setGenre}
                      options={availableGenres}
                      placeholder="Detective, Magic, Sci-Fi..."
                    />
                  </div>
                </div>
              </div>

              {/* Cover Image URL Input */}
              <div>
                <label htmlFor="detail-cover-url" className="block text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-1">
                  Cover Image URL
                </label>
                <input
                  id="detail-cover-url"
                  type="url"
                  value={coverUrl}
                  onChange={(e) => setCoverUrl(e.target.value)}
                  placeholder="https://... cover image link"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 focus:ring-2 focus:ring-amber-500 outline-none text-stone-900 dark:text-stone-100"
                />
              </div>

              {/* Reading Status Controls: DIMA */}
              <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-800 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-full bg-amber-800 text-white flex items-center justify-center text-xs font-bold">
                      D
                    </div>
                    <span className="font-bold text-xs text-stone-900 dark:text-stone-100">
                      Dima&apos;s Reading Status
                    </span>
                  </div>

                  {dimaStatus === 'Finished' && (
                    <div className="flex items-center gap-1.5 text-xs text-stone-600 dark:text-stone-300">
                      <Calendar className="w-3.5 h-3.5 text-emerald-600" />
                      <input
                        type="date"
                        value={dimaDateFinished}
                        onChange={(e) => setDimaDateFinished(e.target.value)}
                        className="px-2 py-1 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900"
                      />
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-1 p-1 bg-stone-200 dark:bg-stone-700/80 rounded-xl">
                  {readingStatuses.map((st) => {
                    const isActive = dimaStatus === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        id={`dima-status-btn-${st.replace(/\s+/g, '-').toLowerCase()}`}
                        onClick={() => handleDimaStatusChange(st)}
                        className={`py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                          isActive
                            ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-white shadow-xs'
                            : 'text-stone-600 dark:text-stone-300 hover:text-stone-900'
                        }`}
                      >
                        {st}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Reading Status Controls: MASHA */}
              <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-800 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-full bg-rose-700 text-white flex items-center justify-center text-xs font-bold">
                      M
                    </div>
                    <span className="font-bold text-xs text-stone-900 dark:text-stone-100">
                      Masha&apos;s Reading Status
                    </span>
                  </div>

                  {mashaStatus === 'Finished' && (
                    <div className="flex items-center gap-1.5 text-xs text-stone-600 dark:text-stone-300">
                      <Calendar className="w-3.5 h-3.5 text-emerald-600" />
                      <input
                        type="date"
                        value={mashaDateFinished}
                        onChange={(e) => setMashaDateFinished(e.target.value)}
                        className="px-2 py-1 text-xs rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900"
                      />
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-1 p-1 bg-stone-200 dark:bg-stone-700/80 rounded-xl">
                  {readingStatuses.map((st) => {
                    const isActive = mashaStatus === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        id={`masha-status-btn-${st.replace(/\s+/g, '-').toLowerCase()}`}
                        onClick={() => handleMashaStatusChange(st)}
                        className={`py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                          isActive
                            ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-white shadow-xs'
                            : 'text-stone-600 dark:text-stone-300 hover:text-stone-900'
                        }`}
                      >
                        {st}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Description Field */}
              <div>
                <label htmlFor="detail-description" className="block text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-1">
                  Description
                </label>
                <textarea
                  id="detail-description"
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Plot overview, synopsis, edition background, or key themes..."
                  className="w-full px-3.5 py-2.5 text-xs sm:text-sm bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-500 resize-y leading-relaxed"
                />
              </div>

              {/* Optional ISBN & Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="detail-isbn" className="block text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-1">
                    ISBN
                  </label>
                  <input
                    id="detail-isbn"
                    type="text"
                    value={isbn}
                    onChange={(e) => setIsbn(e.target.value)}
                    placeholder="e.g. 9780141439518"
                    className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div>
                  <label htmlFor="detail-notes" className="block text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-1">
                    Personal Notes
                  </label>
                  <textarea
                    id="detail-notes"
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Shelf location, edition notes..."
                    className="w-full px-3 py-2 text-xs bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-500 resize-none"
                  />
                </div>
              </div>

              {/* Footer Actions in Edit Mode */}
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-stone-100 dark:border-stone-800">
                <button
                  type="button"
                  id="btn-cancel-edit-mode"
                  onClick={handleCancelEdit}
                  className="px-4 py-2 text-xs font-semibold text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-xl transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  id="btn-save-detail"
                  disabled={!title.trim() || !author.trim()}
                  className="flex items-center gap-1.5 px-5 py-2 text-xs font-bold bg-amber-700 hover:bg-amber-600 text-white rounded-xl shadow-md transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Changes</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
