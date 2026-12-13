import React, { useState } from 'react';
import { X, Plus, Sparkles, Upload, Loader2 } from 'lucide-react';
import { SuggestiveInput } from './SuggestiveInput';
import { BookCover } from './BookCover';
import { compressImageFileToDataUrl } from '../lib/imageUpload';

interface QuickAddModalProps {
  isOpen: boolean;
  onClose: () => void;
  onQuickAdd: (
    title: string,
    author: string,
    genre?: string,
    language?: string,
    coverUrl?: string
  ) => Promise<void>;
  onOpenFullAddWithBarcode: () => void;
  availableLanguages: string[];
  availableGenres: string[];
  authToken?: string;
}

export const QuickAddModal: React.FC<QuickAddModalProps> = ({
  isOpen,
  onClose,
  onQuickAdd,
  onOpenFullAddWithBarcode,
  availableLanguages,
  availableGenres,
  authToken,
}) => {
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [genre, setGenre] = useState('');
  const [language, setLanguage] = useState('Russian');
  const [coverUrl, setCoverUrl] = useState('');
  const [isSearchingCover, setIsSearchingCover] = useState(false);
  const [coverSearchMsg, setCoverSearchMsg] = useState<string | null>(null);
  const [showMore, setShowMore] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  // Automated cover search via backend cover lookup
  const handleFetchCover = async () => {
    if (!title.trim() || !author.trim()) {
      setCoverSearchMsg('Enter both Title and Author to auto-fetch.');
      return;
    }

    setIsSearchingCover(true);
    setCoverSearchMsg('Searching online book covers...');
    try {
      const token =
        authToken ||
        sessionStorage.getItem('home_library_auth_token') ||
        localStorage.getItem('home_library_auth_token');
      const res = await fetch('/api/lookup-cover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ title: title.trim(), author: author.trim() }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.coverUrl) {
          setCoverUrl(data.coverUrl);
          setCoverSearchMsg('Found book cover art!');
        } else {
          setCoverSearchMsg('No online match found. You can paste a link or upload a photo.');
        }
      } else {
        setCoverSearchMsg('No online match found.');
      }
    } catch {
      setCoverSearchMsg('Search timed out. You can paste a link or upload a photo.');
    } finally {
      setIsSearchingCover(false);
    }
  };

  // Upload photo from device with client-side compression
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setError('');
      const compressed = await compressImageFileToDataUrl(file);
      setCoverUrl(compressed);
      setCoverSearchMsg('Photo optimized & uploaded!');
    } catch (err: any) {
      setError(err?.message || 'Could not process selected photo.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !author.trim()) {
      setError('Both Title and Author are required.');
      return;
    }

    try {
      setIsSubmitting(true);
      setError('');
      await onQuickAdd(
        title.trim(),
        author.trim(),
        genre.trim(),
        language.trim() || 'Russian',
        coverUrl.trim() || undefined
      );
      setTitle('');
      setAuthor('');
      setGenre('');
      setCoverUrl('');
      setCoverSearchMsg(null);
      onClose();
    } catch {
      setError('Failed to add book. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      id="quick-add-modal-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs overflow-y-auto"
      onClick={onClose}
    >
      <div
        id="quick-add-modal-card"
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-3xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[92vh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-100 dark:border-stone-800 bg-stone-50 dark:bg-stone-900/60">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-400 flex items-center justify-center">
              <Plus className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-editorial text-lg font-bold text-stone-900 dark:text-stone-100 leading-none">
                Add Book
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                Save a book to the shared family collection
              </p>
            </div>
          </div>
          <button
            type="button"
            id="btn-close-quick-add"
            onClick={onClose}
            className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded-lg hover:bg-stone-200/60 dark:hover:bg-stone-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto flex-1">
          {error && (
            <div className="p-2.5 text-xs text-rose-700 bg-rose-50 dark:bg-rose-950/40 dark:text-rose-300 rounded-lg border border-rose-200 dark:border-rose-900">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="quick-add-title" className="block text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-1">
              Book Title <span className="text-rose-500">*</span>
            </label>
            <input
              id="quick-add-title"
              type="text"
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Master and Margarita"
              className="w-full px-3.5 py-2.5 text-sm bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-800 font-editorial font-bold text-base"
            />
          </div>

          <div>
            <label htmlFor="quick-add-author" className="block text-xs font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-1">
              Author <span className="text-rose-500">*</span>
            </label>
            <input
              id="quick-add-author"
              type="text"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              placeholder="e.g. Mikhail Bulgakov"
              className="w-full px-3.5 py-2.5 text-sm bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-amber-800"
            />
          </div>

          {/* Book Cover Artwork Section (matching Vinyl creation) */}
          <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-700 space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-stone-800 dark:text-stone-200">
                Book Cover
              </label>
              <button
                type="button"
                onClick={handleFetchCover}
                disabled={isSearchingCover || !title.trim() || !author.trim()}
                className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-700 hover:bg-amber-600 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                {isSearchingCover ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>Auto-Fetch Art</span>
              </button>
            </div>

            {coverSearchMsg && (
              <p className="text-xs text-amber-700 dark:text-amber-400 font-medium">
                {coverSearchMsg}
              </p>
            )}

            <div className="flex gap-3.5 items-center">
              <div className="w-16 h-22 rounded-xl overflow-hidden shadow-sm shrink-0 border border-stone-300 dark:border-stone-600 bg-stone-100 dark:bg-stone-800 flex items-center justify-center">
                <BookCover
                  title={title || 'Book Title'}
                  author={author || 'Author'}
                  coverUrl={coverUrl}
                  className="w-full h-full object-cover"
                />
              </div>

              <div className="flex-1 space-y-2">
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-200 dark:bg-stone-700 hover:bg-stone-300 dark:hover:bg-stone-600 text-xs font-bold text-stone-800 dark:text-stone-200 cursor-pointer transition-colors">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload Photo</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                  <span className="text-[11px] text-stone-400">or image URL:</span>
                  {coverUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setCoverUrl('');
                        setCoverSearchMsg(null);
                      }}
                      className="text-[11px] text-rose-500 hover:underline ml-auto"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <input
                  type="url"
                  value={coverUrl}
                  onChange={(e) => setCoverUrl(e.target.value)}
                  placeholder="https://... cover image link"
                  className="w-full px-3 py-1.5 text-xs rounded-xl bg-white dark:bg-stone-900 border border-stone-300 dark:border-stone-700 focus:ring-2 focus:ring-amber-500 outline-none text-stone-900 dark:text-stone-100"
                />
              </div>
            </div>
          </div>

          {/* Optional extra fields toggle */}
          <div>
            <button
              type="button"
              onClick={() => setShowMore(!showMore)}
              className="text-xs font-medium text-amber-800 dark:text-amber-400 hover:underline flex items-center gap-1"
            >
              <span>{showMore ? '- Hide Language & Genre' : '+ Add Language & Genre (Optional)'}</span>
            </button>

            {showMore && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3 pt-3 border-t border-stone-100 dark:border-stone-800 animate-in fade-in">
                <SuggestiveInput
                  id="quick-add-lang"
                  label="Language"
                  value={language}
                  onChange={setLanguage}
                  options={availableLanguages}
                  defaultValue="Russian"
                />
                <SuggestiveInput
                  id="quick-add-genre"
                  label="Genre"
                  value={genre}
                  onChange={setGenre}
                  options={availableGenres}
                  placeholder="Detective, Magic, etc."
                />
              </div>
            )}
          </div>

          {/* Barcode scanner alternative link */}
          <div className="pt-2 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between text-xs text-stone-500 dark:text-stone-400">
            <span>Have a physical book barcode?</span>
            <button
              type="button"
              id="btn-switch-to-barcode"
              onClick={() => {
                onClose();
                onOpenFullAddWithBarcode();
              }}
              className="font-semibold text-stone-800 dark:text-stone-200 hover:text-amber-800 dark:hover:text-amber-400 underline cursor-pointer"
            >
              Scan Barcode
            </button>
          </div>

          {/* Buttons */}
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              id="btn-cancel-quick-add"
              onClick={onClose}
              className="px-4 py-2.5 text-xs font-semibold text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-xl transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              id="btn-submit-quick-add"
              disabled={isSubmitting || !title.trim() || !author.trim()}
              className="flex items-center gap-1.5 px-6 py-2.5 text-xs font-bold bg-amber-700 hover:bg-amber-600 text-white rounded-xl shadow-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Plus className="w-4 h-4" />
              <span>{isSubmitting ? 'Adding...' : 'Add to Library'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
