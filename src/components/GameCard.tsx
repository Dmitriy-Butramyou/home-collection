import React from 'react';
import { Game } from '../types';
import { GameCover } from './GameCover';
import { Users, Clock, Info } from 'lucide-react';

interface GameCardProps {
  game: Game;
  onClick: () => void;
  viewMode?: 'grid' | 'list';
}

export const GameCard: React.FC<GameCardProps> = ({ game, onClick, viewMode = 'grid' }) => {
  const playerLabel =
    game.minPlayers === game.maxPlayers
      ? `${game.minPlayers} ${game.minPlayers === 1 ? 'Player' : 'Players'}`
      : `${game.minPlayers}–${game.maxPlayers} Players`;

  const timeLabel = `${game.playingTime} min`;

  if (viewMode === 'list') {
    return (
      <div
        onClick={onClick}
        className="group flex items-center justify-between p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 hover:border-amber-500/60 dark:hover:border-amber-500/60 shadow-sm hover:shadow-md transition-all cursor-pointer"
      >
        <div className="flex items-center gap-4 min-w-0">
          {/* Thumbnail */}
          <div className="w-16 h-16 sm:w-20 sm:h-20 shrink-0 rounded-xl overflow-hidden shadow-xs ring-1 ring-black/5 dark:ring-white/10">
            <GameCover
              coverUrl={game.coverUrl}
              externalCoverUrl={game.externalCoverUrl}
              localCoverPath={game.localCoverPath}
              title={game.title}
              minPlayers={game.minPlayers}
              maxPlayers={game.maxPlayers}
              playingTime={game.playingTime}
            />
          </div>

          {/* Info */}
          <div className="min-w-0">
            <h3 className="font-editorial text-base sm:text-lg font-bold text-stone-900 dark:text-stone-100 group-hover:text-amber-800 dark:group-hover:text-amber-400 transition-colors truncate">
              {game.title}
            </h3>
            {game.description && (
              <p className="text-xs text-stone-500 dark:text-stone-400 line-clamp-1 mt-0.5">
                {game.description}
              </p>
            )}
            <div className="flex items-center gap-2 mt-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 text-xs font-semibold">
                <Users className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>{playerLabel}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 text-xs font-semibold">
                <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>{timeLabel}</span>
              </span>
            </div>
          </div>
        </div>

        <div className="hidden sm:flex items-center text-stone-400 group-hover:text-amber-600 transition-colors shrink-0 pl-3">
          <Info className="w-4 h-4" />
        </div>
      </div>
    );
  }

  return (
    <div
      onClick={onClick}
      className="group relative flex flex-col bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 overflow-hidden shadow-sm hover:shadow-xl hover:border-amber-500/50 dark:hover:border-amber-500/50 transition-all duration-300 cursor-pointer transform active:scale-98"
    >
      {/* Box Cover Art */}
      <div className="relative w-full aspect-square overflow-hidden bg-stone-100 dark:bg-stone-950">
        <GameCover
          coverUrl={game.coverUrl}
          externalCoverUrl={game.externalCoverUrl}
          localCoverPath={game.localCoverPath}
          title={game.title}
          minPlayers={game.minPlayers}
          maxPlayers={game.maxPlayers}
          playingTime={game.playingTime}
        />

        {/* Quick Time Badge on Corner */}
        <div className="absolute top-2.5 right-2.5 z-20 flex items-center gap-1 px-2.5 py-1 rounded-lg bg-stone-950/85 backdrop-blur-md text-amber-300 text-xs font-bold border border-amber-500/30 shadow-md">
          <Clock className="w-3.5 h-3.5 text-amber-400" />
          <span>{timeLabel}</span>
        </div>
      </div>

      {/* Card Details Body */}
      <div className="p-3.5 sm:p-4 flex flex-col flex-1 justify-between gap-3">
        <div>
          <h3 className="font-editorial text-sm sm:text-base font-bold text-stone-900 dark:text-stone-100 line-clamp-1 group-hover:text-amber-800 dark:group-hover:text-amber-400 transition-colors leading-snug">
            {game.title}
          </h3>
          {game.description ? (
            <p className="text-[11px] sm:text-xs text-stone-500 dark:text-stone-400 line-clamp-2 mt-1 leading-relaxed">
              {game.description}
            </p>
          ) : (
            <p className="text-[11px] text-stone-400 italic mt-1">Standalone box edition</p>
          )}
        </div>

        {/* Visual Pill Badges */}
        <div className="flex items-center justify-between pt-2 border-t border-stone-100 dark:border-stone-800/80 text-xs">
          <div className="flex items-center gap-1.5 font-bold text-stone-700 dark:text-stone-300">
            <Users className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            <span>{playerLabel}</span>
          </div>

          <span className="text-[11px] font-semibold text-stone-400 group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">
            Details &rarr;
          </span>
        </div>
      </div>
    </div>
  );
};
