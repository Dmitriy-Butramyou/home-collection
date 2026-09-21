import React, { useState } from 'react';
import { X, Plus, Sparkles, BookOpen } from 'lucide-react';
import { SuggestiveInput } from './SuggestiveInput';

interface QuickAddModalProps {
  isOpen: boolean;
  onClose: () => void;
  onQuickAdd: (title: string, author: string, genre?: string, language?: string) => Promise<void>;
  onOpenFullAddWithBarcode: () => void;
  availableLanguages: string[];
  availableGenres: string[];
}

export const QuickAddModal: React.FC<QuickAddModalProps> = ({
  isOpen,
  onClose,
  onQuickAdd,
  onOpenFullAddWithBarcode,
  availableLanguages,
  availableGenres,
}) => {
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [genre, setGenre] = useState('');
  const [language, setLanguage] = useState('Russian');
  const [showMore, setShowMore] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !author.trim()) {
      setError('Both Title and Author are required.');
      return;
    }

    try {
      setIsSubmitting(true);
      setError('');
      await onQuickAdd(title.trim(), author.trim(), genre.trim(), language.trim() || 'Russian');
      setTitle('');
      setAuthor('');
      setGenre('');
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
        className="relative w-full max-w-md bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-stone-100 dark:border-stone-800 bg-stone-50 dark:bg-stone-900/60">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-400 flex items-center justify-center">
              <Plus className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-editorial text-lg font-bold text-stone-900 dark:text-stone-100 leading-none">
                Quick Add Book
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                Only Title and Author needed to save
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
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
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
              className="flex items-center gap-1.5 px-6 py-2.5 text-xs font-bold bg-stone-900 hover:bg-stone-800 text-white dark:bg-amber-700 dark:hover:bg-amber-600 rounded-xl shadow-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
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
