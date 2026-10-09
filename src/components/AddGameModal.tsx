import React, { useState } from 'react';
import { Game } from '../types';
import { GameCover } from './GameCover';
import {
  X,
  Plus,
  Sparkles,
  Upload,
  Loader2,
  Users,
  Clock,
  Dices,
} from 'lucide-react';

interface AddGameModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddGame: (gameData: {
    title: string;
    minPlayers: number;
    maxPlayers: number;
    playingTime: number;
    coverUrl?: string;
    description?: string;
  }) => Promise<void>;
  authToken: string;
}

export const AddGameModal: React.FC<AddGameModalProps> = ({
  isOpen,
  onClose,
  onAddGame,
  authToken,
}) => {
  const [title, setTitle] = useState('');
  const [minPlayers, setMinPlayers] = useState<number | string>(1);
  const [maxPlayers, setMaxPlayers] = useState<number | string>(4);
  const [playingTime, setPlayingTime] = useState<number | string>(30);
  const [coverUrl, setCoverUrl] = useState('');
  const [description, setDescription] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [isSearchingOnline, setIsSearchingOnline] = useState(false);
  const [searchFeedback, setSearchFeedback] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleLookupOnline = async () => {
    if (!title.trim()) return;
    setIsSearchingOnline(true);
    setSearchFeedback('Searching board game databases...');
    try {
      const res = await fetch('/api/games/lookup-cover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ title: title.trim() }),
      });

      if (res.ok) {
        const data = await res.json();
        let foundAny = false;
        if (data.coverUrl) {
          setCoverUrl(data.coverUrl);
          foundAny = true;
        }
        if (data.minPlayers) {
          setMinPlayers(data.minPlayers);
          foundAny = true;
        }
        if (data.maxPlayers) {
          setMaxPlayers(data.maxPlayers);
          foundAny = true;
        }
        if (data.playingTime) {
          setPlayingTime(data.playingTime);
          foundAny = true;
        }
        if (data.description && !description) {
          setDescription(data.description);
          foundAny = true;
        }

        if (foundAny) {
          setSearchFeedback('Found matching board game artwork & stats!');
        } else {
          setSearchFeedback('No automatic match found. You can enter details manually or upload box art.');
        }
      } else {
        setSearchFeedback('Online search failed. Enter manually.');
      }
    } catch {
      setSearchFeedback('Lookup failed. Check connection.');
    } finally {
      setIsSearchingOnline(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setSearchFeedback('Image file too large (max 8MB)');
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        setCoverUrl(reader.result);
        setSearchFeedback('Box art uploaded successfully!');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!title.trim()) return;

    // Validation: maxPlayers >= minPlayers
    const minP = Number(minPlayers);
    const maxP = Number(maxPlayers);
    if (isNaN(minP) || isNaN(maxP)) {
      setErrorMessage('Player counts must be numbers.');
      return;
    }
    if (maxP < minP) {
      setErrorMessage('Maximum players must be equal to or greater than minimum players.');
      return;
    }

    // Validation: average time should be int > 0
    const timeNum = Number(playingTime);
    if (!Number.isInteger(timeNum) || timeNum <= 0) {
      setErrorMessage('Average playing time must be an integer greater than 0.');
      return;
    }

    setIsSubmitting(true);
    try {
      await onAddGame({
        title: title.trim(),
        minPlayers: minP,
        maxPlayers: maxP,
        playingTime: timeNum,
        coverUrl: coverUrl.trim() || undefined,
        description: description.trim() || undefined,
      });

      // Reset to requested defaults: min 1, max 4, average time 30
      setTitle('');
      setMinPlayers(1);
      setMaxPlayers(4);
      setPlayingTime(30);
      setCoverUrl('');
      setDescription('');
      setErrorMessage(null);
      setSearchFeedback(null);
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      id="add-game-modal-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto"
      onClick={onClose}
    >
      <div
        id="add-game-modal-card"
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-3xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col animate-in fade-in zoom-in-95 duration-200"
      >
        {/* Top Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-stone-100 dark:border-stone-800 bg-stone-50/50 dark:bg-stone-900/50">
          <div className="flex items-center gap-2">
            <Dices className="w-5 h-5 text-amber-600" />
            <h2 className="font-editorial text-lg font-bold text-stone-900 dark:text-stone-100">
              Add Board Game
            </h2>
          </div>
          <button
            type="button"
            id="btn-close-add-game"
            onClick={onClose}
            className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded-xl hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Scroll Content */}
        <form onSubmit={handleSubmit} className="overflow-y-auto p-6 space-y-4 flex-1">
          {/* Top Live Preview + Title row */}
          <div className="flex flex-col sm:flex-row gap-4 items-center sm:items-start">
            {/* Live box art preview thumbnail */}
            <div className="w-24 h-24 sm:w-28 sm:h-28 shrink-0 rounded-2xl overflow-hidden shadow-md ring-1 ring-black/10 dark:ring-white/10 bg-stone-100 dark:bg-stone-950">
              <GameCover
                coverUrl={coverUrl}
                title={title || 'Game Title'}
                minPlayers={Number(minPlayers) || 1}
                maxPlayers={Number(maxPlayers) || 4}
                playingTime={Number(playingTime) || 30}
              />
            </div>

            {/* Title & Auto-Search */}
            <div className="flex-1 w-full space-y-2">
              <div>
                <label
                  htmlFor="add-game-title"
                  className="block text-xs font-bold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-1"
                >
                  Game Title <span className="text-rose-500">*</span>
                </label>
                <div className="flex gap-2">
                  <input
                    id="add-game-title"
                    type="text"
                    required
                    placeholder="e.g. Catan, 7 Wonders, Azul..."
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="flex-1 px-3.5 py-2.5 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 text-sm font-semibold focus:ring-2 focus:ring-amber-500 outline-none text-stone-900 dark:text-stone-100"
                  />
                  <button
                    type="button"
                    onClick={handleLookupOnline}
                    disabled={isSearchingOnline || !title.trim()}
                    className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold shadow-sm transition-transform active:scale-95 cursor-pointer disabled:opacity-50"
                    title="Automatically fetch box art and stats online"
                  >
                    {isSearchingOnline ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )}
                    <span className="hidden sm:inline">Auto-Fetch</span>
                  </button>
                </div>
              </div>

              {searchFeedback && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                  {searchFeedback}
                </p>
              )}
            </div>
          </div>

          {/* Player Count & Session Time */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            {/* Min Players */}
            <div>
              <label
                htmlFor="add-game-min-players"
                className="flex items-center gap-1.5 text-xs font-bold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-1"
              >
                <Users className="w-3.5 h-3.5 text-amber-600" />
                <span>Min Players</span>
              </label>
              <input
                id="add-game-min-players"
                type="number"
                value={minPlayers}
                onChange={(e) => {
                  setMinPlayers(e.target.value);
                  setErrorMessage(null);
                }}
                className="w-full px-3.5 py-2 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 text-xs font-semibold focus:ring-2 focus:ring-amber-500 outline-none text-stone-900 dark:text-stone-100"
              />
            </div>

            {/* Max Players */}
            <div>
              <label
                htmlFor="add-game-max-players"
                className="flex items-center gap-1.5 text-xs font-bold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-1"
              >
                <Users className="w-3.5 h-3.5 text-amber-600" />
                <span>Max Players</span>
              </label>
              <input
                id="add-game-max-players"
                type="number"
                value={maxPlayers}
                onChange={(e) => {
                  setMaxPlayers(e.target.value);
                  setErrorMessage(null);
                }}
                className="w-full px-3.5 py-2 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 text-xs font-semibold focus:ring-2 focus:ring-amber-500 outline-none text-stone-900 dark:text-stone-100"
              />
            </div>

            {/* Playing Time */}
            <div>
              <label
                htmlFor="add-game-playing-time"
                className="flex items-center gap-1.5 text-xs font-bold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-1"
              >
                <Clock className="w-3.5 h-3.5 text-amber-600" />
                <span>Avg Time (Min)</span>
              </label>
              <input
                id="add-game-playing-time"
                type="number"
                value={playingTime}
                onChange={(e) => {
                  setPlayingTime(e.target.value);
                  setErrorMessage(null);
                }}
                className="w-full px-3.5 py-2 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 text-xs font-semibold focus:ring-2 focus:ring-amber-500 outline-none text-stone-900 dark:text-stone-100"
              />
            </div>
          </div>

          {/* Validation Error Banner */}
          {errorMessage && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-400 text-xs font-medium">
              {errorMessage}
            </div>
          )}

          {/* Box Art Cover URL or Upload */}
          <div className="space-y-1.5">
            <label
              htmlFor="add-game-cover-url"
              className="block text-xs font-bold text-stone-700 dark:text-stone-300 uppercase tracking-wider"
            >
              Box Art Image URL
            </label>
            <div className="flex gap-2">
              <input
                id="add-game-cover-url"
                type="url"
                value={coverUrl}
                onChange={(e) => setCoverUrl(e.target.value)}
                placeholder="https://... image link or upload photo"
                className="flex-1 px-3.5 py-2 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 text-xs font-semibold focus:ring-2 focus:ring-amber-500 outline-none text-stone-900 dark:text-stone-100"
              />
              <label className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-xs font-bold text-stone-700 dark:text-stone-200 border border-stone-300 dark:border-stone-700 transition-colors cursor-pointer shrink-0">
                <Upload className="w-3.5 h-3.5" />
                <span>Upload</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {/* Description */}
          <div>
            <label
              htmlFor="add-game-description"
              className="block text-xs font-bold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-1"
            >
              Description / Key Mechanics (Optional)
            </label>
            <textarea
              id="add-game-description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Quick overview of rules, theme, or expansion notes..."
              className="w-full px-3.5 py-2 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 text-xs focus:ring-2 focus:ring-amber-500 outline-none text-stone-900 dark:text-stone-100 leading-relaxed resize-y"
            />
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-stone-100 dark:border-stone-800">
            <button
              type="button"
              id="btn-cancel-add-game"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-xl transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              id="btn-submit-add-game"
              disabled={isSubmitting || !title.trim()}
              className="flex items-center gap-2 px-5 py-2.5 text-xs font-bold bg-amber-600 hover:bg-amber-500 text-white rounded-xl shadow-md transition-transform active:scale-95 cursor-pointer disabled:opacity-50"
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
