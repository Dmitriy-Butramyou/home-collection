import React, { useState } from 'react';
import { Disc3 } from 'lucide-react';

interface VinylCoverProps {
  coverUrl?: string;
  externalCoverUrl?: string | null;
  localCoverPath?: string | null;
  title: string;
  artist: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

export const VinylCover: React.FC<VinylCoverProps> = ({
  coverUrl,
  externalCoverUrl,
  localCoverPath,
  title,
  artist,
  className = '',
  size = 'md',
}) => {
  const [localFailed, setLocalFailed] = useState(false);
  const [externalFailed, setExternalFailed] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);

  React.useEffect(() => {
    setLocalFailed(false);
    setExternalFailed(false);
    setIsLoaded(false);
  }, [coverUrl, externalCoverUrl, localCoverPath]);

  // Priority 1: localCoverPath
  // Priority 2: externalCoverUrl (or legacy coverUrl)
  // Priority 3: Local Placeholder Image
  let activeSrc: string | null = null;
  const normalizedLocal = localCoverPath
    ? (localCoverPath.startsWith('http') || localCoverPath.startsWith('/')
        ? localCoverPath
        : `/${localCoverPath}`)
    : null;
  const fallbackExternal = externalCoverUrl || coverUrl || null;

  if (normalizedLocal && !localFailed) {
    activeSrc = normalizedLocal;
  } else if (fallbackExternal && !externalFailed) {
    activeSrc = fallbackExternal;
  }

  const handleImageError = () => {
    if (activeSrc === normalizedLocal) {
      setLocalFailed(true);
      setIsLoaded(false);
    } else {
      setExternalFailed(true);
    }
  };

  // If no cover or error loading both images, render sleek vinyl sleeve placeholder
  if (!activeSrc) {
    return (
      <div
        className={`relative aspect-square w-full rounded-xl overflow-hidden bg-gradient-to-br from-stone-900 via-stone-850 to-stone-950 flex flex-col items-center justify-center p-4 text-center border border-stone-800 shadow-md select-none group ${className}`}
      >
        {/* Subtle vinyl groove circular patterns */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-20">
          <div className="w-[85%] h-[85%] rounded-full border border-stone-600/40 flex items-center justify-center">
            <div className="w-[70%] h-[70%] rounded-full border border-stone-600/30 flex items-center justify-center">
              <div className="w-[50%] h-[50%] rounded-full border border-stone-600/30 flex items-center justify-center">
                <div className="w-[28%] h-[28%] rounded-full bg-amber-700/60 border-2 border-stone-900 flex items-center justify-center">
                  <div className="w-2.5 h-2.5 rounded-full bg-stone-950 border border-stone-700" />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Center label */}
        <div className="relative z-10 flex flex-col items-center justify-center max-w-[90%]">
          <Disc3 className="w-8 h-8 text-amber-500/80 mb-2 animate-spin-slow" />
          <p className="text-xs font-bold text-white line-clamp-2 leading-tight">
            {title || 'Unknown Album'}
          </p>
          <p className="text-[11px] text-stone-400 mt-1 line-clamp-1 font-medium">
            {artist || 'Unknown Artist'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`relative aspect-square w-full rounded-xl overflow-hidden bg-stone-900 shadow-md group ${className}`}
    >
      {/* Vinyl record sleeve edge overlay / sheen effect */}
      <img
        src={activeSrc}
        alt={`${title} by ${artist}`}
        loading="lazy"
        onLoad={() => setIsLoaded(true)}
        onError={handleImageError}
        className={`w-full h-full object-cover transition-transform duration-500 group-hover:scale-105 ${
          isLoaded ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Loading skeleton */}
      {!isLoaded && (
        <div className="absolute inset-0 bg-stone-850 animate-pulse flex items-center justify-center">
          <Disc3 className="w-8 h-8 text-stone-700 animate-spin" />
        </div>
      )}

      {/* Sleeve spine / gloss reflection */}
      <div className="absolute inset-0 bg-gradient-to-tr from-black/25 via-transparent to-white/10 pointer-events-none" />
      <div className="absolute inset-y-0 left-0 w-1 bg-black/40 pointer-events-none" />
    </div>
  );
};
