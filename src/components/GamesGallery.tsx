import React, { useState, useMemo } from 'react';
import { Game, GameSortOption } from '../types';
import { GameCard } from './GameCard';
import {
  Search,
  ArrowUpDown,
  Plus,
  Dices,
  Users,
  Clock,
  Sparkles,
  FileSpreadsheet,
  X,
  Loader2,
  LayoutGrid,
  List,
  Filter,
  Zap,
} from 'lucide-react';

interface GamesGalleryProps {
  games: Game[];
  isLoading: boolean;
  onSelectGame: (game: Game) => void;
  onOpenAddModal: () => void;
  authToken: string;
  isGuest?: boolean;
}

export const GamesGallery: React.FC<GamesGalleryProps> = ({
  games,
  isLoading,
  onSelectGame,
  onOpenAddModal,
  authToken,
  isGuest = false,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [playerFilter, setPlayerFilter] = useState<number | 'all'>('all');
  const [timeFilter, setTimeFilter] = useState<'all' | '30' | '60' | '120'>('all');
  const [sortBy, setSortBy] = useState<GameSortOption>('title_asc');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [isExporting, setIsExporting] = useState(false);

  // Statistics calculation
  const stats = useMemo(() => {
    const totalCount = games.length;
    const quickGames = games.filter((g) => g.playingTime <= 30).length;
    const mediumGames = games.filter((g) => g.playingTime > 30 && g.playingTime <= 60).length;
    const partyGames = games.filter((g) => g.maxPlayers >= 5).length;
    const avgDuration =
      totalCount > 0
        ? Math.round(games.reduce((sum, g) => sum + g.playingTime, 0) / totalCount)
        : 0;

    return {
      totalCount,
      quickGames,
      mediumGames,
      partyGames,
      avgDuration,
    };
  }, [games]);

  // Filtering & Sorting
  const filteredGames = useMemo(() => {
    const list = games.filter((g) => {
      // 1. Search by title
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        if (!g.title.toLowerCase().includes(q)) return false;
      }

      // 2. Filter by Player Count (game accommodates exactly X players: minPlayers <= X && maxPlayers >= X)
      if (playerFilter !== 'all') {
        const count = Number(playerFilter);
        if (g.minPlayers > count || g.maxPlayers < count) {
          return false;
        }
      }

      // 3. Filter by Time: < 30, < 60, < 120 minutes
      if (timeFilter !== 'all') {
        const maxTime = parseInt(timeFilter, 10);
        if (g.playingTime > maxTime) {
          return false;
        }
      }

      return true;
    });

    // Sort
    list.sort((a, b) => {
      if (sortBy === 'title_asc') {
        return a.title.localeCompare(b.title, 'en', { sensitivity: 'base' });
      }
      if (sortBy === 'title_desc') {
        return b.title.localeCompare(a.title, 'en', { sensitivity: 'base' });
      }
      if (sortBy === 'time_asc') {
        return a.playingTime - b.playingTime;
      }
      if (sortBy === 'time_desc') {
        return b.playingTime - a.playingTime;
      }
      if (sortBy === 'players_asc') {
        return a.minPlayers - b.minPlayers || a.maxPlayers - b.maxPlayers;
      }
      if (sortBy === 'players_desc') {
        return b.maxPlayers - a.maxPlayers || b.minPlayers - a.minPlayers;
      }
      if (sortBy === 'recent') {
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      }
      return 0;
    });

    return list;
  }, [games, searchQuery, playerFilter, timeFilter, sortBy]);

  // Export CSV
  const handleExportCsv = async () => {
    setIsExporting(true);
    try {
      const res = await fetch('/api/games/export-csv', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const blob = await res.blob();
        const today = new Date().toISOString().split('T')[0];
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `board_games_${today}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
    } catch (err) {
      console.error('Failed to export games CSV:', err);
    } finally {
      setIsExporting(false);
    }
  };

  // Quick preset helper
  const handleQuickPreset = (preset: '2p' | '4p' | 'quick' | 'party') => {
    if (preset === '2p') {
      setPlayerFilter(2);
      setTimeFilter('all');
    } else if (preset === '4p') {
      setPlayerFilter(4);
      setTimeFilter('all');
    } else if (preset === 'quick') {
      setTimeFilter('30');
    } else if (preset === 'party') {
      setPlayerFilter(5);
      setTimeFilter('all');
    }
  };

  return (
    <div className="space-y-6 pb-20">
      {/* 1. Header Stats Banner */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-stone-900 via-stone-900 to-amber-950/80 text-white p-6 sm:p-8 shadow-xl border border-stone-800">
        {/* Background stylized dice/board pattern graphic */}
        <div className="absolute -right-12 -top-12 w-64 h-64 rounded-full border-8 border-stone-800/40 pointer-events-none opacity-40 flex items-center justify-center">
          <div className="w-48 h-48 rounded-full border-4 border-stone-700/30 flex items-center justify-center">
            <div className="w-24 h-24 rounded-full bg-amber-800/30" />
          </div>
        </div>

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <h1 className="font-editorial text-3xl sm:text-4xl font-black tracking-tight text-white">
              Board Games
            </h1>
            <p className="text-sm text-stone-300 max-w-xl">
              Family collection of tabletop games.
            </p>
          </div>

          {/* Quick Actions in Banner (Owner Only) */}
          {!isGuest && (
            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                type="button"
                id="btn-export-games-csv"
                onClick={handleExportCsv}
                disabled={isExporting}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-stone-800/90 hover:bg-stone-750 text-stone-200 text-xs font-bold border border-stone-700 transition-colors shadow-sm cursor-pointer disabled:opacity-50"
                title="Export complete board games list to CSV"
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
                id="btn-add-board-game"
                onClick={onOpenAddModal}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold shadow-lg transition-transform active:scale-95 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Game</span>
              </button>
            </div>
          )}
        </div>

        {/* 3 Metric Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 mt-6 pt-6 border-t border-stone-800/80">
          {/* Total Games */}
          <div className="p-4 rounded-2xl bg-stone-950/60 backdrop-blur-md border border-stone-800/70">
            <div className="flex items-center justify-between text-xs font-semibold text-amber-400/90 uppercase tracking-wider mb-1">
              <span>Collection Size</span>
              <Dices className="w-4 h-4 text-amber-400" />
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              {stats.totalCount} <span className="text-sm font-normal text-stone-400">Games</span>
            </div>
            <p className="text-[11px] text-stone-400 mt-1">
              {stats.partyGames} games support 5+ players
            </p>
          </div>

          {/* Average Playing Time */}
          <div className="p-4 rounded-2xl bg-stone-950/60 backdrop-blur-md border border-stone-800/70">
            <div className="flex items-center justify-between text-xs font-semibold text-stone-400 uppercase tracking-wider mb-1">
              <span>Average Duration</span>
              <Clock className="w-4 h-4 text-amber-500" />
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              ~{stats.avgDuration} <span className="text-sm font-normal text-stone-400">Minutes</span>
            </div>
            <p className="text-[11px] text-stone-400 mt-1">
              {stats.quickGames} quick games under 30m
            </p>
          </div>

          {/* Quick Decision Helper */}
          <div className="p-4 rounded-2xl bg-stone-950/60 backdrop-blur-md border border-stone-800/70">
            <div className="flex items-center justify-between text-xs font-semibold text-stone-400 uppercase tracking-wider mb-1">
              <span>Quick Picks</span>
              <Sparkles className="w-4 h-4 text-amber-400" />
            </div>
            <div className="flex items-center gap-1.5 flex-wrap mt-1">
              <button
                type="button"
                onClick={() => handleQuickPreset('2p')}
                className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-200 transition-colors cursor-pointer"
              >
                2 Players
              </button>
              <button
                type="button"
                onClick={() => handleQuickPreset('4p')}
                className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-200 transition-colors cursor-pointer"
              >
                4 Players
              </button>
              <button
                type="button"
                onClick={() => handleQuickPreset('quick')}
                className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-amber-600/30 hover:bg-amber-600/50 text-amber-200 border border-amber-500/30 transition-colors cursor-pointer"
              >
                &le; 30 min
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Utility Filters Bar: Search, Player Count Filter, Time Filter, Sort */}
      <div className="bg-white dark:bg-stone-900 rounded-3xl p-5 shadow-sm border border-stone-200 dark:border-stone-800 space-y-4">
        {/* Top Filter Row: Search & View Mode */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {/* Search Input */}
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400" />
            <input
              type="text"
              id="game-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search board games by title..."
              className="w-full pl-10 pr-9 py-2.5 text-sm bg-stone-50 dark:bg-stone-800/80 border border-stone-200 dark:border-stone-700 rounded-2xl focus:ring-2 focus:ring-amber-500 outline-none text-stone-900 dark:text-stone-100 placeholder:text-stone-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Sort Dropdown & View Mode Switcher */}
          <div className="flex items-center gap-2 self-end sm:self-auto">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-500 dark:text-stone-400">
              <ArrowUpDown className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sort:</span>
            </div>

            <select
              id="game-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as GameSortOption)}
              className="py-2 px-3 text-xs font-semibold bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl text-stone-800 dark:text-stone-200 focus:ring-2 focus:ring-amber-500 outline-none cursor-pointer"
            >
              <option value="title_asc">Title (A &rarr; Z)</option>
              <option value="title_desc">Title (Z &rarr; A)</option>
              <option value="time_asc">Time (Shortest first)</option>
              <option value="time_desc">Time (Longest first)</option>
              <option value="players_asc">Fewest Players</option>
              <option value="players_desc">Most Players</option>
              <option value="recent">Recently Added</option>
            </select>

            {/* View Mode Toggle */}
            <div className="flex items-center p-0.5 bg-stone-100 dark:bg-stone-800 rounded-xl border border-stone-200 dark:border-stone-700 ml-1">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  viewMode === 'grid'
                    ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-white shadow-xs'
                    : 'text-stone-400 hover:text-stone-700 dark:hover:text-stone-200'
                }`}
                title="Grid Card View"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-white shadow-xs'
                    : 'text-stone-400 hover:text-stone-700 dark:hover:text-stone-200'
                }`}
                title="List View"
              >
                <List className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Filter Controls Row: Player Count & Playing Time */}
        <div className="pt-3 border-t border-stone-100 dark:border-stone-800/80 flex flex-col md:flex-row md:items-center justify-between gap-4">
          {/* Player Count Filter Buttons */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="flex items-center gap-1 text-xs font-bold text-stone-600 dark:text-stone-400 uppercase tracking-wider mr-1">
              <Users className="w-3.5 h-3.5 text-amber-600" />
              <span>Group Size:</span>
            </span>

            {(['all', 1, 2, 3, 4, 5, 6] as const).map((p) => {
              const isActive = playerFilter === p;
              const label = p === 'all' ? 'All Sizes' : p === 6 ? '6+ Players' : `${p} ${p === 1 ? 'Player' : 'Players'}`;
              return (
                <button
                  key={String(p)}
                  type="button"
                  id={`filter-player-${p}`}
                  onClick={() => setPlayerFilter(p)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    isActive
                      ? 'bg-amber-600 text-white shadow-sm'
                      : 'bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Time Filter Buttons */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="flex items-center gap-1 text-xs font-bold text-stone-600 dark:text-stone-400 uppercase tracking-wider mr-1">
              <Clock className="w-3.5 h-3.5 text-amber-600" />
              <span>Time:</span>
            </span>

            {[
              { val: 'all', label: 'All Times' },
              { val: '30', label: '< 30 min' },
              { val: '60', label: '< 60 min' },
              { val: '120', label: '< 120 min' },
            ].map(({ val, label }) => {
              const isActive = timeFilter === val;
              return (
                <button
                  key={val}
                  type="button"
                  id={`filter-time-${val}`}
                  onClick={() => setTimeFilter(val as any)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    isActive
                      ? 'bg-amber-600 text-white shadow-sm'
                      : 'bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-300'
                  }`}
                >
                  {label}
                </button>
              );
            })}

            {/* Clear All Filters Button */}
            {(playerFilter !== 'all' || timeFilter !== 'all' || searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setPlayerFilter('all');
                  setTimeFilter('all');
                  setSearchQuery('');
                }}
                className="text-xs text-rose-600 dark:text-rose-400 hover:underline font-bold ml-1 cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 3. Empty State */}
      {filteredGames.length === 0 && !isLoading && (
        <div className="text-center py-16 px-4 bg-white dark:bg-stone-900 rounded-3xl border border-dashed border-stone-300 dark:border-stone-800 space-y-4">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 flex items-center justify-center">
            <Dices className="w-8 h-8" />
          </div>
          <h3 className="font-editorial text-xl font-bold text-stone-900 dark:text-stone-100">
            No board games match your filters
          </h3>
          <p className="text-sm text-stone-500 dark:text-stone-400 max-w-md mx-auto">
            {searchQuery || playerFilter !== 'all' || timeFilter !== 'all'
              ? 'Try widening your player count or duration limits, or clear search.'
              : 'Add your first board game to begin tracking play time and player sizes.'}
          </p>
          {searchQuery || playerFilter !== 'all' || timeFilter !== 'all' ? (
            <button
              type="button"
              onClick={() => {
                setPlayerFilter('all');
                setTimeFilter('all');
                setSearchQuery('');
              }}
              className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 text-xs font-bold text-stone-800 dark:text-stone-200 transition-colors cursor-pointer"
            >
              Clear Filters
            </button>
          ) : !isGuest ? (
            <button
              type="button"
              onClick={onOpenAddModal}
              className="flex items-center gap-2 px-5 py-2.5 mx-auto rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold shadow-md transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add First Board Game</span>
            </button>
          ) : null}
        </div>
      )}

      {/* 4. Games Display: Cards Grid or List */}
      {filteredGames.length > 0 && (
        <>
          <div className="flex items-center justify-between text-xs text-stone-500 dark:text-stone-400 px-1">
            <span>
              Showing <strong className="text-stone-900 dark:text-stone-100">{filteredGames.length}</strong> {filteredGames.length === 1 ? 'game' : 'games'}
            </span>
            {playerFilter !== 'all' && (
              <span className="font-semibold text-amber-700 dark:text-amber-400">
                Fitting exactly {playerFilter} {playerFilter === 1 ? 'player' : 'players'}
              </span>
            )}
          </div>

          {viewMode === 'grid' ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-6">
              {filteredGames.map((game) => (
                <GameCard
                  key={game.id}
                  game={game}
                  onClick={() => onSelectGame(game)}
                  viewMode="grid"
                />
              ))}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredGames.map((game) => (
                <GameCard
                  key={game.id}
                  game={game}
                  onClick={() => onSelectGame(game)}
                  viewMode="list"
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};
