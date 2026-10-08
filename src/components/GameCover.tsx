import React, { useState } from 'react';
import { Dices, Users, Clock } from 'lucide-react';

interface GameCoverProps {
  coverUrl?: string;
  title: string;
  minPlayers?: number;
  maxPlayers?: number;
  playingTime?: number;
  className?: string;
}

export const GameCover: React.FC<GameCoverProps> = ({
  coverUrl,
  title,
  minPlayers,
  maxPlayers,
  playingTime,
  className = '',
}) => {
  const [imageError, setImageError] = useState(false);

  // Palette based on game title hash for unique procedural stylized box art
  const hash = title.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
  const colorPalettes = [
    'from-amber-700 via-orange-800 to-amber-950',
    'from-emerald-700 via-teal-800 to-emerald-950',
    'from-indigo-700 via-blue-800 to-indigo-950',
    'from-rose-700 via-pink-800 to-rose-950',
    'from-violet-700 via-purple-800 to-violet-950',
    'from-cyan-700 via-blue-800 to-slate-950',
  ];
  const palette = colorPalettes[hash % colorPalettes.length];

  if (coverUrl && !imageError) {
    return (
      <div className={`relative w-full h-full overflow-hidden bg-stone-900 ${className}`}>
        <img
          src={coverUrl}
          alt={title}
          onError={() => setImageError(true)}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          loading="lazy"
        />
      </div>
    );
  }

  // Procedural box art fallback
  return (
    <div
      className={`relative w-full h-full overflow-hidden bg-gradient-to-br ${palette} text-white p-4 flex flex-col justify-between select-none border border-white/10 ${className}`}
    >
      {/* Box art border embellishments */}
      <div className="absolute inset-2 border border-white/20 rounded-xl pointer-events-none" />

      {/* Top Header */}
      <div className="relative z-10 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-white/80">
        <span className="flex items-center gap-1">
          <Dices className="w-3.5 h-3.5" />
          <span>Board Game</span>
        </span>
        {playingTime && (
          <span className="flex items-center gap-0.5 text-white/90">
            <Clock className="w-3 h-3" />
            <span>{playingTime}m</span>
          </span>
        )}
      </div>

      {/* Center Game Title */}
      <div className="relative z-10 my-auto text-center px-1">
        <h4 className="font-editorial text-base sm:text-lg font-black leading-tight drop-shadow-md text-white line-clamp-3">
          {title}
        </h4>
        <div className="w-8 h-0.5 bg-amber-400/80 mx-auto mt-2 rounded-full" />
      </div>

      {/* Bottom Footer Info */}
      <div className="relative z-10 flex items-center justify-center text-[10px] font-bold text-white/80 bg-black/30 backdrop-blur-xs py-1 px-2 rounded-lg">
        {minPlayers && maxPlayers ? (
          <span className="flex items-center gap-1">
            <Users className="w-3 h-3 text-amber-300" />
            <span>
              {minPlayers === maxPlayers
                ? `${minPlayers} Players`
                : `${minPlayers}–${maxPlayers} Players`}
            </span>
          </span>
        ) : (
          <span>Classic Edition</span>
        )}
      </div>
    </div>
  );
};
