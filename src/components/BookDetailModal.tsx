import React, { useState, useEffect } from 'react';
import { Book, ReadingStatus } from '../types';
import { BookCover } from './BookCover';
import { SuggestiveInput } from './SuggestiveInput';
import {
  X,
  Trash2,
  Calendar,
  Save,
  Search,
  Loader2,
  Upload,
  Camera,
  BookOpen,
  User,
  Sparkles,
  ExternalLink,
} from 'lucide-react';

interface BookDetailModalProps {
  book: Book | null;
  onClose: () => void;
  onSave: (updated: Book) => void;
  onDelete: (id: string) => void;
  availableLanguages: string[];
  availableGenres: string[];
}

const readingStatuses: ReadingStatus[] = ['Not Read', 'Reading Now', 'Finished'];

export const BookDetailModal: React.FC<BookDetailModalProps> = ({
  book,
  onClose,
  onSave,
  onDelete,
  availableLanguages,
  availableGenres,
}) => {
  const [title, setTitle] = useState(book?.title || '');
  const [author, setAuthor] = useState(book?.author || '');
  const [language, setLanguage] = useState(book?.language || 'Russian');
  const [genre, setGenre] = useState(book?.genre || '');
  const [coverUrl, setCoverUrl] = useState(book?.coverUrl || '');
  const [dimaStatus, setDimaStatus] = useState<ReadingStatus>(book?.dimaStatus || 'Not Read');
  const [mashaStatus, setMashaStatus] = useState<ReadingStatus>(book?.mashaStatus || 'Not Read');
  const [dimaDateFinished, setDimaDateFinished] = useState(book?.dimaDateFinished || '');
  const [mashaDateFinished, setMashaDateFinished] = useState(book?.mashaDateFinished || '');
  const [isbn, setIsbn] = useState(book?.isbn || '');
  const [notes, setNotes] = useState(book?.notes || '');

  const [isSearchingCover, setIsSearchingCover] = useState(false);
  const [searchMsg, setSearchMsg] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  useEffect(() => {
    if (book) {
      setTitle(book.title || '');
      setAuthor(book.author || '');
      setLanguage(book.language || 'Russian');
      setGenre(book.genre || '');
      setCoverUrl(book.coverUrl || '');
      setDimaStatus(book.dimaStatus || 'Not Read');
      setMashaStatus(book.mashaStatus || 'Not Read');
      setDimaDateFinished(book.dimaDateFinished || '');
      setMashaDateFinished(book.mashaDateFinished || '');
      setIsbn(book.isbn || '');
      setNotes(book.notes || '');
      setShowDeleteConfirm(false);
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
      const token = localStorage.getItem('home_library_auth_token');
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
        setSearchMsg('Cover found and updated!');
      } else {
        setSearchMsg('No cover found online. You can upload a photo.');
      }
    } catch {
      setSearchMsg('Search failed. Check connection.');
    } finally {
      setIsSearchingCover(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        setCoverUrl(reader.result);
        setSearchMsg('Cover image uploaded!');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = () => {
    if (!book || !title.trim() || !author.trim()) return;
    const finalLanguage = language.trim() ? language.trim() : 'Russian';

    onSave({
      ...book,
      title: title.trim(),
      author: author.trim(),
      language: finalLanguage,
      genre: genre.trim(),
      coverUrl: coverUrl.trim(),
      dimaStatus,
      mashaStatus,
      dimaDateFinished: dimaStatus === 'Finished' ? (dimaDateFinished || getToday()) : undefined,
      mashaDateFinished: mashaStatus === 'Finished' ? (mashaDateFinished || getToday()) : undefined,
      isbn: isbn.trim(),
      notes: notes.trim(),
      updatedAt: new Date().toISOString(),
    });
    onClose();
  };

  if (!book) return null;

  return (
    <div
      id="book-detail-modal-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-xs overflow-y-auto"
      onClick={onClose}
    >
      <div
        id="book-detail-modal-card"
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-xl max-h-[92vh] flex flex-col bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-100 dark:border-stone-800 bg-stone-50/80 dark:bg-stone-900/80">
          <div className="flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-amber-800 dark:text-amber-400" />
            <h2 className="font-editorial text-lg font-bold text-stone-900 dark:text-stone-100">
              Book Details
            </h2>
          </div>
          <button
            type="button"
            id="btn-close-book-detail"
            onClick={onClose}
            className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded-lg hover:bg-stone-200/60 dark:hover:bg-stone-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Top Section: Cover + Basic Info */}
          <div className="flex flex-col sm:flex-row gap-5">
            <div className="flex flex-col items-center sm:items-start shrink-0">
              <BookCover title={title} author={author} coverUrl={coverUrl} size="lg" />

              {/* Cover actions */}
              <div className="mt-3 flex flex-col gap-1.5 w-full">
                <button
                  type="button"
                  id="btn-fetch-cover-online"
                  onClick={handleFetchCoverOnline}
                  disabled={isSearchingCover}
                  className={`w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all border ${
                    isSearchingCover
                      ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700/60 cursor-wait'
                      : 'bg-stone-100 dark:bg-stone-800 hover:bg-amber-50 dark:hover:bg-amber-950/30 hover:text-amber-900 dark:hover:text-amber-200 hover:border-amber-300 dark:hover:border-amber-700 text-stone-800 dark:text-stone-200 border-stone-200 dark:border-stone-700 active:scale-[0.98]'
                  }`}
                >
                  {isSearchingCover ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-700 dark:text-amber-400" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  <span>{isSearchingCover ? 'Searching...' : 'Find Cover'}</span>
                </button>

                <label
                  htmlFor="cover-file-input"
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 rounded-lg transition-colors border border-stone-200 dark:border-stone-700 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Upload / Photo</span>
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
                <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-1.5 text-center sm:text-left">
                  {searchMsg}
                </p>
              )}
            </div>

            {/* Title & Author Inputs */}
            <div className="flex-1 space-y-3.5">
              <div>
                <label htmlFor="detail-title" className="block text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-1">
                  Title <span className="text-rose-500">*</span>
                </label>
                <input
                  id="detail-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-lg text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-800 font-editorial font-bold text-base"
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
                  className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-lg text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-800"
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

          {/* Reading Status Controls: DIMA */}
          <div className="p-4 rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-800 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-full bg-amber-800 text-white flex items-center justify-center text-xs font-bold">
                  D
                </div>
                <span className="font-semibold text-sm text-stone-900 dark:text-stone-100">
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
                    className="px-2 py-1 text-xs rounded border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900"
                  />
                </div>
              )}
            </div>

            {/* Segmented Control */}
            <div className="grid grid-cols-3 gap-1 p-1 bg-stone-200 dark:bg-stone-700/80 rounded-lg">
              {readingStatuses.map((st) => {
                const isActive = dimaStatus === st;
                return (
                  <button
                    key={st}
                    type="button"
                    id={`dima-status-btn-${st.replace(/\s+/g, '-').toLowerCase()}`}
                    onClick={() => handleDimaStatusChange(st)}
                    className={`py-2 text-xs font-semibold rounded-md transition-all ${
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
          <div className="p-4 rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-800 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-full bg-rose-700 text-white flex items-center justify-center text-xs font-bold">
                  M
                </div>
                <span className="font-semibold text-sm text-stone-900 dark:text-stone-100">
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
                    className="px-2 py-1 text-xs rounded border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900"
                  />
                </div>
              )}
            </div>

            {/* Segmented Control */}
            <div className="grid grid-cols-3 gap-1 p-1 bg-stone-200 dark:bg-stone-700/80 rounded-lg">
              {readingStatuses.map((st) => {
                const isActive = mashaStatus === st;
                return (
                  <button
                    key={st}
                    type="button"
                    id={`masha-status-btn-${st.replace(/\s+/g, '-').toLowerCase()}`}
                    onClick={() => handleMashaStatusChange(st)}
                    className={`py-2 text-xs font-semibold rounded-md transition-all ${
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
                className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-lg text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-800"
              />
            </div>

            <div>
              <label htmlFor="detail-cover-url" className="block text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-1">
                Cover Image URL
              </label>
              <input
                id="detail-cover-url"
                type="text"
                value={coverUrl}
                onChange={(e) => setCoverUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-lg text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-800"
              />
            </div>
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
              placeholder="Comments, edition details, physical bookshelf location..."
              className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-lg text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-800 resize-none"
            />
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between px-5 py-4 border-t border-stone-100 dark:border-stone-800 bg-stone-50/80 dark:bg-stone-900/80">
          <div>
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
                  className="px-2.5 py-1 text-xs font-bold bg-rose-600 text-white rounded-md hover:bg-rose-700"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(false)}
                  className="px-2 py-1 text-xs text-stone-500 hover:text-stone-800"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                id="btn-delete-book"
                onClick={() => setShowDeleteConfirm(true)}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              id="btn-cancel-detail"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              id="btn-save-detail"
              onClick={handleSave}
              className="flex items-center gap-1.5 px-5 py-2 text-xs font-bold bg-stone-900 hover:bg-stone-800 text-white dark:bg-amber-700 dark:hover:bg-amber-600 rounded-lg shadow-sm transition-colors"
            >
              <Save className="w-4 h-4" />
              <span>Save Changes</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
