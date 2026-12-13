import React, { useState } from 'react';
import { Vinyl } from '../types';
import { VinylCover } from './VinylCover';
import { compressImageFileToDataUrl } from '../lib/imageUpload';
import {
  X,
  Plus,
  Sparkles,
  Upload,
  Loader2,
  Tag,
  Disc3,
  Calendar,
} from 'lucide-react';

interface AddVinylModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddVinyl: (data: {
    artist: string;
    title: string;
    price?: number | null;
    coverUrl?: string;
    dateAdded?: string;
  }) => Promise<void>;
  authToken: string;
}

export const AddVinylModal: React.FC<AddVinylModalProps> = ({
  isOpen,
  onClose,
  onAddVinyl,
  authToken,
}) => {
  const [artist, setArtist] = useState('');
  const [title, setTitle] = useState('');
  const [price, setPrice] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [dateAdded, setDateAdded] = useState(() => new Date().toISOString().split('T')[0]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSearchingCover, setIsSearchingCover] = useState(false);
  const [coverSearchMsg, setCoverSearchMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  // Automated cover art search
  const handleFetchCover = async () => {
    if (!artist.trim() || !title.trim()) {
      setCoverSearchMsg('Enter both Artist and Album Title to search.');
      return;
    }

    setIsSearchingCover(true);
    setCoverSearchMsg('Searching high-resolution artwork...');
    try {
      const res = await fetch('/api/vinyls/lookup-cover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ artist: artist.trim(), title: title.trim() }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.coverUrl) {
          setCoverUrl(data.coverUrl);
          setCoverSearchMsg('Found album cover art!');
        } else {
          setCoverSearchMsg('No online match found. You can upload a photo or paste a link.');
        }
      }
    } catch {
      setCoverSearchMsg('Search timed out. You can upload a photo manually.');
    } finally {
      setIsSearchingCover(false);
    }
  };

  // Manual photo upload from device with client-side compression
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const compressed = await compressImageFileToDataUrl(file);
      setCoverUrl(compressed);
      setCoverSearchMsg('Photo optimized & uploaded!');
    } catch (err: any) {
      setCoverSearchMsg(err?.message || 'Could not process selected photo.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!artist.trim() || !title.trim()) return;

    setIsSubmitting(true);
    try {
      const parsedPrice = price.trim() !== '' ? Number(price.replace(',', '.')) : null;

      await onAddVinyl({
        artist: artist.trim(),
        title: title.trim(),
        price: isNaN(parsedPrice as number) ? null : parsedPrice,
        coverUrl: coverUrl.trim(),
        dateAdded: dateAdded || undefined,
      });

      // Reset and close
      setArtist('');
      setTitle('');
      setPrice('');
      setCoverUrl('');
      setCoverSearchMsg(null);
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/80 backdrop-blur-md animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-lg bg-white dark:bg-stone-900 rounded-3xl shadow-2xl border border-stone-200 dark:border-stone-800 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-stone-100 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-900/60">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-amber-700 text-white flex items-center justify-center shadow-sm">
              <Disc3 className="w-5 h-5 animate-spin-slow" />
            </div>
            <div>
              <h3 className="font-editorial text-lg font-bold text-stone-900 dark:text-white">
                Add Vinyl Record
              </h3>
              <p className="text-[11px] text-stone-500">Track a new album in the shared collection</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="overflow-y-auto p-6 space-y-4 flex-1">
          {/* Artist (Mandatory) */}
          <div>
            <label className="block text-xs font-bold text-stone-700 dark:text-stone-300 mb-1">
              Artist or Band <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              value={artist}
              onChange={(e) => setArtist(e.target.value)}
              placeholder="e.g. Linkin Park, Amy Winehouse"
              className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 focus:ring-2 focus:ring-amber-500 outline-none text-stone-900 dark:text-stone-100"
            />
          </div>

          {/* Album Title (Mandatory) */}
          <div>
            <label className="block text-xs font-bold text-stone-700 dark:text-stone-300 mb-1">
              Album Title <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Meteora, Back to Black"
              className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 focus:ring-2 focus:ring-amber-500 outline-none text-stone-900 dark:text-stone-100"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Price (Optional) */}
            <div>
              <label className="block text-xs font-bold text-stone-700 dark:text-stone-300 mb-1">
                Purchase Price (€) <span className="text-stone-400 font-normal">(Optional)</span>
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 font-bold">
                  €
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="e.g. 29.99"
                  className="w-full pl-8 pr-3.5 py-2.5 text-sm rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 focus:ring-2 focus:ring-amber-500 outline-none text-stone-900 dark:text-stone-100"
                />
              </div>
            </div>

            {/* Date Added */}
            <div>
              <label className="block text-xs font-bold text-stone-700 dark:text-stone-300 mb-1">
                Date Added
              </label>
              <input
                type="date"
                value={dateAdded}
                onChange={(e) => setDateAdded(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 focus:ring-2 focus:ring-amber-500 outline-none text-stone-900 dark:text-stone-100"
              />
            </div>
          </div>

          {/* Automated & Manual Cover Artwork */}
          <div className="p-4 rounded-2xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-700 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-stone-800 dark:text-stone-200">
                Album Artwork
              </label>
              <button
                type="button"
                onClick={handleFetchCover}
                disabled={isSearchingCover || !artist.trim() || !title.trim()}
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

            <div className="flex gap-4 items-center">
              <div className="w-20 h-20 rounded-xl overflow-hidden shadow-sm flex-shrink-0 border border-stone-300 dark:border-stone-600">
                <VinylCover coverUrl={coverUrl} title={title} artist={artist} className="w-full h-full" />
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
                </div>

                <input
                  type="url"
                  value={coverUrl}
                  onChange={(e) => setCoverUrl(e.target.value)}
                  placeholder="https://... cover image link"
                  className="w-full px-3 py-1.5 text-xs rounded-xl bg-white dark:bg-stone-900 border border-stone-300 dark:border-stone-700 focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>
            </div>
          </div>

          {/* Submit Buttons */}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-stone-100 dark:border-stone-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-bold text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !artist.trim() || !title.trim()}
              className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-amber-700 hover:bg-amber-600 text-white text-xs font-bold shadow-md transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Plus className="w-4 h-4" />
              )}
              <span>Add to Collection</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
