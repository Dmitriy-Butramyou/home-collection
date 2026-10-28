import React, { useState, useEffect } from 'react';
import { Game } from '../types';
import { GameCover } from './GameCover';
import {
  X,
  Trash2,
  Save,
  Users,
  Clock,
  Sparkles,
  Edit3,
  Dices,
  FileText,
  Upload,
  Loader2,
  Calendar,
} from 'lucide-react';

interface GameDetailModalProps {
  game: Game | null;
  onClose: () => void;
  onSave: (id: string, updates: Partial<Game>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  authToken: string;
  isGuest?: boolean;
}

export const GameDetailModal: React.FC<GameDetailModalProps> = ({
  game,
  onClose,
  onSave,
  onDelete,
  authToken,
  isGuest = false,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isSearchingCover, setIsSearchingCover] = useState(false);
  const [searchMsg, setSearchMsg] = useState<string | null>(null);

  // Form edit states
  const [title, setTitle] = useState(game?.title || '');
  const [minPlayers, setMinPlayers] = useState<number | string>(game?.minPlayers ?? 1);
  const [maxPlayers, setMaxPlayers] = useState<number | string>(game?.maxPlayers ?? 4);
  const [playingTime, setPlayingTime] = useState<number | string>(game?.playingTime ?? 30);
  const [coverUrl, setCoverUrl] = useState(game?.coverUrl || '');
  const [description, setDescription] = useState(game?.description || '');
  const [editError, setEditError] = useState<string | null>(null);

  useEffect(() => {
    if (game) {
      setTitle(game.title || '');
      setMinPlayers(game.minPlayers ?? 1);
      setMaxPlayers(game.maxPlayers ?? 4);
      setPlayingTime(game.playingTime ?? 30);
      setCoverUrl(game.coverUrl || '');
      setDescription(game.description || '');
      setIsEditing(false);
      setConfirmDelete(false);
      setSearchMsg(null);
      setEditError(null);
    }
  }, [game]);

  if (!game) return null;

  const handleFetchOnlineInfo = async () => {
    setIsSearchingCover(true);
    setSearchMsg('Searching board game databases...');
    try {
      const res = await fetch('/api/games/lookup-cover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ title }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.coverUrl) {
          setCoverUrl(data.coverUrl);
          setSearchMsg('Box art found!');
        } else {
          setSearchMsg('No box art found. You can upload an image.');
        }
        if (data.minPlayers && (!minPlayers || minPlayers === 1)) {
          setMinPlayers(data.minPlayers);
        }
        if (data.maxPlayers) {
          setMaxPlayers(data.maxPlayers);
        }
        if (data.playingTime) {
          setPlayingTime(data.playingTime);
        }
        if (data.description && !description) {
          setDescription(data.description);
        }
      } else {
        setSearchMsg('Lookup service temporarily unavailable.');
      }
    } catch {
      setSearchMsg('Search failed. Check network connection.');
    } finally {
      setIsSearchingCover(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setSearchMsg('Image file too large (max 8MB)');
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        setCoverUrl(reader.result);
        setSearchMsg('Photo uploaded!');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCancelEdit = () => {
    if (game) {
      setTitle(game.title || '');
      setMinPlayers(game.minPlayers ?? 1);
      setMaxPlayers(game.maxPlayers ?? 4);
      setPlayingTime(game.playingTime ?? 30);
      setCoverUrl(game.coverUrl || '');
      setDescription(game.description || '');
    }
    setEditError(null);
    setIsEditing(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditError(null);
    if (!title.trim()) return;

    const minP = Number(minPlayers);
    const maxP = Number(maxPlayers);
    if (isNaN(minP) || isNaN(maxP)) {
      setEditError('Player counts must be numbers.');
      return;
    }
    if (maxP < minP) {
      setEditError('Maximum players must be equal to or greater than minimum players.');
      return;
    }

    const timeNum = Number(playingTime);
    if (!Number.isInteger(timeNum) || timeNum <= 0) {
      setEditError('Average playing time must be an integer greater than 0.');
      return;
    }

    setIsSaving(true);
    try {
      await onSave(game.id, {
        title: title.trim(),
        minPlayers: minP,
        maxPlayers: maxP,
        playingTime: timeNum,
        coverUrl: coverUrl.trim(),
        description: description.trim(),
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
      await onDelete(game.id);
      onClose();
    } finally {
      setIsDeleting(false);
    }
  };

  const playerDisplay =
    game.minPlayers === game.maxPlayers
      ? `${game.minPlayers} ${game.minPlayers === 1 ? 'Player' : 'Players'}`
      : `${game.minPlayers}–${game.maxPlayers} Players`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      id="game-detail-modal-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-md animate-in fade-in duration-200 overflow-y-auto"
      onClick={onClose}
    >
      <div
        id="game-detail-modal-card"
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-3xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col animate-in fade-in zoom-in-95 duration-200"
      >
        {/* Top Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-stone-100 dark:border-stone-800 bg-stone-50/50 dark:bg-stone-900/50">
          <div className="flex items-center gap-2 text-xs font-semibold text-stone-500 uppercase tracking-wider">
            <Dices className="w-4 h-4 text-amber-600" />
            <span>Board Game Details</span>
          </div>

          <div className="flex items-center gap-2">
            {!isGuest && !isEditing && (
              <button
                type="button"
                id="btn-edit-game-detail"
                onClick={() => setIsEditing(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-stone-700 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-800 transition-colors cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
            )}

            <button
              type="button"
              id="btn-close-game-detail"
              onClick={onClose}
              className="p-2 rounded-xl text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="overflow-y-auto p-6 flex-1">
          {!isEditing ? (
            /* VIEW MODE */
            <div className="flex flex-col md:flex-row gap-6 items-center md:items-start">
              {/* Left: Box Cover */}
              <div className="w-56 sm:w-64 aspect-square shrink-0 rounded-2xl overflow-hidden shadow-2xl ring-1 ring-black/10 dark:ring-white/10 relative group bg-stone-100 dark:bg-stone-950">
                <GameCover
                  coverUrl={game.coverUrl}
                  externalCoverUrl={game.externalCoverUrl}
                  localCoverPath={game.localCoverPath}
                  title={game.title}
                  minPlayers={game.minPlayers}
                  maxPlayers={game.maxPlayers}
                  playingTime={game.playingTime}
                  className="w-full h-full"
                />
              </div>

              {/* Right: Metadata & Stats */}
              <div className="flex-1 flex flex-col justify-between w-full space-y-5">
                <div>
                  <h2 className="font-editorial text-2xl sm:text-3xl font-extrabold text-stone-900 dark:text-white leading-tight">
                    {game.title}
                  </h2>
                  <p className="text-xs font-semibold text-amber-800 dark:text-amber-400 mt-1 uppercase tracking-wider">
                    Board Game Collection
                  </p>
                </div>

                {/* 2 Utility Stat Cards: Players & Time */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Players Card */}
                  <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-900/50 flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-600/20 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                      <Users className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-[11px] font-bold text-amber-900/70 dark:text-amber-300 uppercase tracking-wider">
                        Player Range
                      </p>
                      <p className="text-base font-extrabold text-amber-950 dark:text-amber-200">
                        {playerDisplay}
                      </p>
                    </div>
                  </div>

                  {/* Playing Time Card */}
                  <div className="p-3.5 rounded-2xl bg-stone-100 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-700 flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-stone-200 dark:bg-stone-700 text-stone-600 dark:text-stone-300 flex items-center justify-center shrink-0">
                      <Clock className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-[11px] font-bold text-stone-500 uppercase tracking-wider">
                        Session Length
                      </p>
                      <p className="text-base font-extrabold text-stone-800 dark:text-stone-200">
                        ~{game.playingTime} minutes
                      </p>
                    </div>
                  </div>
                </div>

                {/* Description Overview */}
                {game.description && (
                  <div className="p-4 rounded-2xl bg-stone-50 dark:bg-stone-800/50 border border-stone-200 dark:border-stone-700 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-stone-500 uppercase tracking-wider">
                      <FileText className="w-3.5 h-3.5" />
                      <span>Overview & Key Mechanics</span>
                    </div>
                    <p className="text-xs sm:text-sm text-stone-700 dark:text-stone-300 whitespace-pre-wrap leading-relaxed">
                      {game.description}
                    </p>
                  </div>
                )}

                {/* Date Added Metadata */}
                <div className="flex items-center gap-2 text-xs text-stone-400">
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Added {game.createdAt ? game.createdAt.split('T')[0] : 'to library'}</span>
                </div>

                {/* Delete Record Area */}
                {!isGuest && (
                  <div className="pt-4 border-t border-stone-100 dark:border-stone-800 flex justify-end items-center">
                    <button
                      type="button"
                      onClick={handleDelete}
                      disabled={isDeleting}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{confirmDelete ? 'Click again to confirm delete' : 'Delete Game'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* EDIT MODE */
            <form onSubmit={handleSave} className="space-y-4">
              {/* Title */}
              <div>
                <label className="block text-xs font-bold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-1.5">
                  Game Title <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 text-sm font-semibold focus:ring-2 focus:ring-amber-500 outline-none text-stone-900 dark:text-stone-100"
                />
              </div>

              {/* Min & Max Players + Playing Time */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-1.5">
                    Min Players
                  </label>
                  <input
                    type="number"
                    value={minPlayers}
                    onChange={(e) => {
                      setMinPlayers(e.target.value);
                      setEditError(null);
                    }}
                    className="w-full px-3.5 py-2 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 text-xs font-semibold focus:ring-2 focus:ring-amber-500 outline-none text-stone-900 dark:text-stone-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-1.5">
                    Max Players
                  </label>
                  <input
                    type="number"
                    value={maxPlayers}
                    onChange={(e) => {
                      setMaxPlayers(e.target.value);
                      setEditError(null);
                    }}
                    className="w-full px-3.5 py-2 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 text-xs font-semibold focus:ring-2 focus:ring-amber-500 outline-none text-stone-900 dark:text-stone-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-1.5">
                    Average Time (Min)
                  </label>
                  <input
                    type="number"
                    value={playingTime}
                    onChange={(e) => {
                      setPlayingTime(e.target.value);
                      setEditError(null);
                    }}
                    className="w-full px-3.5 py-2 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 text-xs font-semibold focus:ring-2 focus:ring-amber-500 outline-none text-stone-900 dark:text-stone-100"
                  />
                </div>
              </div>

              {/* Edit Validation Error Banner */}
              {editError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-400 text-xs font-medium">
                  {editError}
                </div>
              )}

              {/* Cover Art Section */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-stone-700 dark:text-stone-300 uppercase tracking-wider">
                  Box Art Image URL
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={coverUrl}
                    onChange={(e) => setCoverUrl(e.target.value)}
                    placeholder="https://... image link"
                    className="flex-1 px-3.5 py-2 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 text-xs font-semibold focus:ring-2 focus:ring-amber-500 outline-none text-stone-900 dark:text-stone-100"
                  />
                  <button
                    type="button"
                    onClick={handleFetchOnlineInfo}
                    disabled={isSearchingCover || !title.trim()}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-xs font-bold text-stone-700 dark:text-stone-200 border border-stone-300 dark:border-stone-700 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isSearchingCover ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    )}
                    <span>Auto-Fetch</span>
                  </button>

                  <label className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-xs font-bold text-stone-700 dark:text-stone-200 border border-stone-300 dark:border-stone-700 transition-colors cursor-pointer">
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
                {searchMsg && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-400">{searchMsg}</p>
                )}
              </div>

              {/* Description */}
              <div>
                <label className="block text-xs font-bold text-stone-700 dark:text-stone-300 uppercase tracking-wider mb-1.5">
                  Description / Overview
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Gameplay synopsis, theme, or special components..."
                  className="w-full px-3.5 py-2 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 text-xs focus:ring-2 focus:ring-amber-500 outline-none text-stone-900 dark:text-stone-100 leading-relaxed resize-y"
                />
              </div>

              {/* Actions */}
              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-stone-100 dark:border-stone-800">
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  className="px-4 py-2 text-xs font-bold text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-xl transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving || !title.trim()}
                  className="flex items-center gap-2 px-5 py-2 text-xs font-bold bg-amber-600 hover:bg-amber-500 text-white rounded-xl shadow-md transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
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
