import React from 'react';
import { Vinyl } from '../types';
import { VinylCover } from './VinylCover';
import { Tag } from 'lucide-react';

interface VinylCardProps {
  vinyl: Vinyl;
  onClick: () => void;
  showPrices?: boolean;
}

export const VinylCard: React.FC<VinylCardProps> = ({ vinyl, onClick, showPrices = false }) => {
  const formattedPrice =
    showPrices && vinyl.price !== null && vinyl.price !== undefined
      ? `€${Number(vinyl.price).toFixed(2)}`
      : null;

  return (
    <div
      onClick={onClick}
      className="group relative flex flex-col cursor-pointer transition-all duration-300 transform active:scale-98"
    >
      {/* Vinyl Disc Peeking out behind sleeve on hover */}
      <div className="relative w-full aspect-square mb-2.5">
        <div
          className="absolute top-[4%] right-1.5 w-[92%] aspect-square rounded-full bg-stone-950 border border-stone-800/90 shadow-xl pointer-events-none transition-all duration-300 ease-out group-hover:translate-x-[22%] group-hover:rotate-45 flex items-center justify-center opacity-90"
          aria-hidden="true"
        >
          {/* Outer Vinyl Grooves */}
          <div className="w-[84%] aspect-square rounded-full border border-stone-800/70 flex items-center justify-center">
            {/* Middle Vinyl Grooves */}
            <div className="w-[72%] aspect-square rounded-full border border-stone-750/80 flex items-center justify-center">
              {/* Inner Vinyl Grooves */}
              <div className="w-[58%] aspect-square rounded-full border border-stone-800/60 flex items-center justify-center">
                {/* Center Record Label (Amber/Vintage sticker) */}
                <div className="w-[35%] aspect-square rounded-full bg-gradient-to-br from-amber-700 via-amber-800 to-amber-950 border-2 border-stone-900 flex items-center justify-center shadow-inner">
                  {/* Center Spindle Hole */}
                  <div className="w-2.5 h-2.5 rounded-full bg-stone-950 border border-stone-800 shadow-inner" />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Sleeve Cover Art */}
        <div className="relative z-10 w-full h-full rounded-2xl overflow-hidden shadow-md group-hover:shadow-2xl transition-all duration-300 ring-1 ring-black/10 dark:ring-white/10 group-hover:ring-amber-500/40">
          <VinylCover
            coverUrl={vinyl.coverUrl}
            externalCoverUrl={vinyl.externalCoverUrl}
            localCoverPath={vinyl.localCoverPath}
            title={vinyl.title}
            artist={vinyl.artist}
            className="w-full h-full"
          />

          {/* Price Badge on Cover Corner */}
          {formattedPrice && (
            <div className="absolute top-2.5 right-2.5 z-20 flex items-center gap-1 px-2.5 py-1 rounded-lg bg-stone-950/85 backdrop-blur-md text-amber-300 text-xs font-bold border border-amber-500/30 shadow-md">
              <Tag className="w-3 h-3 text-amber-400" />
              <span>{formattedPrice}</span>
            </div>
          )}
        </div>
      </div>

      {/* Primary Display Labels */}
      <div className="px-1 flex flex-col">
        {/* Album Title (Primary) */}
        <h3 className="font-editorial text-sm sm:text-base font-bold text-stone-900 dark:text-stone-100 line-clamp-1 leading-snug group-hover:text-amber-800 dark:group-hover:text-amber-400 transition-colors">
          {vinyl.title}
        </h3>

        {/* Artist (Secondary) */}
        <p className="text-xs font-medium text-stone-600 dark:text-stone-400 line-clamp-1 mt-0.5">
          {vinyl.artist}
        </p>

        {/* Date added / price indicator */}
        <div className="flex items-center justify-between text-[11px] text-stone-400 dark:text-stone-500 mt-1">
          <span>{vinyl.dateAdded ? vinyl.dateAdded.split('T')[0] : 'Added'}</span>
          {showPrices && !formattedPrice && (
            <span className="text-stone-400 dark:text-stone-600 italic">No price</span>
          )}
        </div>
      </div>
    </div>
  );
};
