import React, { useState, useEffect } from 'react';
import { Vinyl } from '../types';
import { VinylCover } from './VinylCover';
import { compressImageFileToDataUrl } from '../lib/imageUpload';
import {
  X,
  Edit3,
  Trash2,
  Tag,
  Calendar,
  Sparkles,
  Upload,
  Link,
  Check,
  Loader2,
  Disc3,
  ExternalLink,
} from 'lucide-react';

interface VinylDetailModalProps {
  vinyl: Vinyl;
  onClose: () => void;
  onSave: (id: string, updates: Partial<Vinyl>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  authToken: string;
  showPrices?: boolean;
  isGuest?: boolean;
}

export const VinylDetailModal: React.FC<VinylDetailModalProps> = ({
  vinyl,
  onClose,
  onSave,
  onDelete,
  authToken,
  showPrices = false,
  isGuest = false,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSearchingCover, setIsSearchingCover] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [coverSearchMsg, setCoverSearchMsg] = useState<string | null>(null);

  // Form states for edit mode
  const [artist, setArtist] = useState(vinyl.artist);
  const [title, setTitle] = useState(vinyl.title);
  const [price, setPrice] = useState<string>(
    vinyl.price !== null && vinyl.price !== undefined ? String(vinyl.price) : ''
  );
  const [coverUrl, setCoverUrl] = useState(vinyl.coverUrl || '');
  const [dateAdded, setDateAdded] = useState(vinyl.dateAdded || '');

  // Re-sync edit form whenever selected vinyl changes or refreshes
  useEffect(() => {
    setArtist(vinyl.artist || '');
    setTitle(vinyl.title || '');
    setPrice(vinyl.price !== null && vinyl.price !== undefined ? String(vinyl.price) : '');
    setCoverUrl(vinyl.coverUrl || '');
    setDateAdded(vinyl.dateAdded || '');
    setConfirmDelete(false);
    setCoverSearchMsg(null);
    setIsEditing(false);
  }, [vinyl]);

  // Handle image upload from device with client-side compression
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const compressed = await compressImageFileToDataUrl(file);
      setCoverUrl(compressed);
      setCoverSearchMsg('Custom photo optimized & loaded!');
    } catch (err: any) {
      setCoverSearchMsg(err?.message || 'Could not process selected photo.');
    }
  };

  // Automated cover art search from API
  const handleFetchCoverFromApi = async () => {
    if (!artist.trim() || !title.trim()) {
      setCoverSearchMsg('Enter both artist & album title to search.');
      return;
    }

    setIsSearchingCover(true);
    setCoverSearchMsg('Searching music metadata...');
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
          setCoverSearchMsg('Found high-res cover art!');
        } else {
          setCoverSearchMsg('No cover art found online. You can upload a photo.');
        }
      }
    } catch {
      setCoverSearchMsg('Search failed. Try uploading a photo manually.');
    } finally {
      setIsSearchingCover(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!artist.trim() || !title.trim()) return;

    setIsSaving(true);
    try {
      const parsedPrice = price.trim() !== '' ? Number(price.replace(',', '.')) : null;

      await onSave(vinyl.id, {
        artist: artist.trim(),
        title: title.trim(),
        price: isNaN(parsedPrice as number) ? null : parsedPrice,
        coverUrl: coverUrl.trim(),
        dateAdded: dateAdded.trim() || undefined,
      });
      setIsEditing(false);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setIsDeleting(true);
    try {
      await onDelete(vinyl.id);
      onClose();
    } finally {
      setIsDeleting(false);
    }
  };

  const formattedPrice =
    showPrices
      ? vinyl.price !== null && vinyl.price !== undefined
        ? `€${Number(vinyl.price).toFixed(2)}`
        : 'Price not recorded'
      : '****';

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/80 backdrop-blur-md animate-in fade-in duration-200"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-2xl bg-white dark:bg-stone-900 rounded-3xl shadow-2xl border border-stone-200 dark:border-stone-800 overflow-hidden max-h-[92vh] flex flex-col"
      >
        {/* Top bar with Close button */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-stone-100 dark:border-stone-800 bg-stone-50/50 dark:bg-stone-900/50">
          <div className="flex items-center gap-2 text-xs font-semibold text-stone-500 uppercase tracking-wider">
            <Disc3 className="w-4 h-4 text-amber-600 animate-spin-slow" />
            <span>Vinyl Details</span>
          </div>

          <div className="flex items-center gap-2">
            {!isEditing && !isGuest && (
              <button
                type="button"
                onClick={() => setIsEditing(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-stone-700 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-800 transition-colors cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable content */}
        <div className="overflow-y-auto p-6 flex-1">
          {!isEditing || isGuest ? (
            /* VIEW MODE */
            <div className="flex flex-col md:flex-row gap-6 items-center md:items-start">
              {/* Large Square Artwork */}
              <div className="w-64 sm:w-72 aspect-square flex-shrink-0 rounded-2xl overflow-hidden shadow-2xl ring-1 ring-black/10 dark:ring-white/10 relative group">
                <VinylCover
                  coverUrl={vinyl.coverUrl}
                  externalCoverUrl={vinyl.externalCoverUrl}
                  localCoverPath={vinyl.localCoverPath}
                  title={vinyl.title}
                  artist={vinyl.artist}
                  className="w-full h-full"
                />
              </div>

              {/* Album Metadata & Financial Details */}
              <div className="flex-1 flex flex-col justify-between w-full space-y-5">
                <div>
                  <h2 className="font-editorial text-2xl sm:text-3xl font-extrabold text-stone-900 dark:text-white leading-tight">
                    {vinyl.title}
                  </h2>
                  <p className="text-base sm:text-lg font-semibold text-amber-800 dark:text-amber-400 mt-1">
                    {vinyl.artist}
                  </p>
                </div>

                {/* Info Cards */}
                <div className={`grid ${isGuest ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'} gap-3`}>
                  {/* Price Paid Card (Owner Only) */}
                  {!isGuest && (
                    <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-900/50 flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-amber-600/20 text-amber-700 dark:text-amber-400 flex items-center justify-center flex-shrink-0">
                        <Tag className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="text-[11px] font-bold text-amber-900/70 dark:text-amber-300 uppercase tracking-wider">
                          Purchase Cost
                        </p>
                        <p className="text-lg font-extrabold text-amber-950 dark:text-amber-200">
                          {formattedPrice}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Date Added Card */}
                  <div className="p-3.5 rounded-2xl bg-stone-100 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-700 flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-stone-200 dark:bg-stone-700 text-stone-600 dark:text-stone-300 flex items-center justify-center flex-shrink-0">
                      <Calendar className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-[11px] font-bold text-stone-500 uppercase tracking-wider">
                        Date Added
                      </p>
                      <p className="text-sm font-bold text-stone-800 dark:text-stone-200">
                        {vinyl.dateAdded ? vinyl.dateAdded.split('T')[0] : 'Not recorded'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Auto Cover Re-fetch Action (Owner Only) */}
                {!vinyl.coverUrl && !isGuest && (
                  <button
                    type="button"
                    onClick={async () => {
                      setIsEditing(true);
                      await handleFetchCoverFromApi();
                    }}
                    className="flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-xs font-bold text-stone-800 dark:text-stone-200 transition-colors"
                  >
                    <Sparkles className="w-4 h-4 text-amber-500" />
                    <span>Search Cover Artwork Online</span>
                  </button>
                )}

                {/* Delete Record Area (Owner Only) */}
                {!isGuest && (
                  <div className="pt-4 border-t border-stone-100 dark:border-stone-800 flex justify-end items-center">
                    <button
                      type="button"
                      onClick={handleDelete}
                      disabled={isDeleting}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{confirmDelete ? 'Click again to confirm delete' : 'Delete Record'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* EDIT MODE */
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Artist Name */}
                <div>
                  <label className="block text-xs font-bold text-stone-700 dark:text-stone-300 mb-1">
                    Artist / Band <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={artist}
                    onChange={(e) => setArtist(e.target.value)}
                    placeholder="e.g. Linkin Park"
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                </div>

                {/* Album Title */}
                <div>
                  <label className="block text-xs font-bold text-stone-700 dark:text-stone-300 mb-1">
                    Album Title <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Meteora"
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Price Paid */}
                <div>
                  <label className="block text-xs font-bold text-stone-700 dark:text-stone-300 mb-1">
                    Purchase Price (€)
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
                      className="w-full pl-8 pr-3.5 py-2.5 text-sm rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 focus:ring-2 focus:ring-amber-500 outline-none"
                    />
                  </div>
                  <p className="text-[11px] text-stone-400 mt-1">Specific amount spent to buy this record.</p>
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
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                </div>
              </div>

              {/* Cover Art Section: Automation & Manual Override */}
              <div className="p-4 rounded-2xl bg-stone-50 dark:bg-stone-800/70 border border-stone-200 dark:border-stone-700 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-stone-800 dark:text-stone-200">
                    Album Artwork (Automation & Manual Override)
                  </label>
                  <button
                    type="button"
                    onClick={handleFetchCoverFromApi}
                    disabled={isSearchingCover}
                    className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-700 hover:bg-amber-600 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isSearchingCover ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>Auto-Find Cover Art</span>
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
                    {/* Manual Upload Button */}
                    <div className="flex items-center gap-2">
                      <label className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-stone-200 dark:bg-stone-700 hover:bg-stone-300 dark:hover:bg-stone-600 text-xs font-bold text-stone-800 dark:text-stone-200 cursor-pointer transition-colors">
                        <Upload className="w-3.5 h-3.5" />
                        <span>Upload Photo</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleFileUpload}
                          className="hidden"
                        />
                      </label>
                      <span className="text-[11px] text-stone-400">or paste image URL below:</span>
                    </div>

                    {/* Manual URL input */}
                    <input
                      type="url"
                      value={coverUrl}
                      onChange={(e) => setCoverUrl(e.target.value)}
                      placeholder="https://example.com/cover.jpg"
                      className="w-full px-3 py-1.5 text-xs rounded-xl bg-white dark:bg-stone-900 border border-stone-300 dark:border-stone-700 focus:ring-2 focus:ring-amber-500 outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Bottom Buttons */}
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-stone-100 dark:border-stone-800">
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving || !artist.trim() || !title.trim()}
                  className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-amber-700 hover:bg-amber-600 text-white text-xs font-bold shadow-md transition-colors disabled:opacity-50"
                >
                  {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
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
