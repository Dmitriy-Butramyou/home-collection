import React, { useState, useEffect } from 'react';
import { Book as BookIcon } from 'lucide-react';

interface BookCoverProps {
  title: string;
  author: string;
  coverUrl?: string;
  externalCoverUrl?: string | null;
  localCoverPath?: string | null;
  className?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

// Elegant book cloth palettes for books without image covers
const BOOK_PALETTES = [
  { bg: 'from-amber-950 to-stone-900', border: 'border-amber-700/40', accent: '#d97706', text: 'text-amber-100', spine: 'bg-amber-900' },
  { bg: 'from-slate-900 to-stone-950', border: 'border-slate-700/40', accent: '#94a3b8', text: 'text-slate-100', spine: 'bg-slate-800' },
  { bg: 'from-emerald-950 to-stone-900', border: 'border-emerald-700/40', accent: '#10b981', text: 'text-emerald-100', spine: 'bg-emerald-900' },
  { bg: 'from-rose-950 to-stone-900', border: 'border-rose-700/40', accent: '#f43f5e', text: 'text-rose-100', spine: 'bg-rose-900' },
  { bg: 'from-indigo-950 to-stone-900', border: 'border-indigo-700/40', accent: '#6366f1', text: 'text-indigo-100', spine: 'bg-indigo-900' },
  { bg: 'from-amber-900 to-amber-950', border: 'border-amber-600/40', accent: '#f59e0b', text: 'text-amber-50', spine: 'bg-amber-800' },
  { bg: 'from-teal-950 to-stone-900', border: 'border-teal-700/40', accent: '#14b8a6', text: 'text-teal-100', spine: 'bg-teal-900' },
  { bg: 'from-red-950 to-stone-950', border: 'border-red-800/40', accent: '#ef4444', text: 'text-red-100', spine: 'bg-red-900' },
];

function getPalette(str: string) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  const index = Math.abs(hash) % BOOK_PALETTES.length;
  return BOOK_PALETTES[index];
}

export const BookCover: React.FC<BookCoverProps> = ({
  title,
  author,
  coverUrl,
  externalCoverUrl,
  localCoverPath,
  className = '',
  size = 'md',
}) => {
  const [localFailed, setLocalFailed] = useState(false);
  const [externalFailed, setExternalFailed] = useState(false);

  useEffect(() => {
    setLocalFailed(false);
    setExternalFailed(false);
  }, [coverUrl, externalCoverUrl, localCoverPath]);

  const palette = getPalette(title + author);

  const sizeClasses = {
    sm: 'w-12 h-16 text-[9px]',
    md: 'w-20 h-28 text-[11px]',
    lg: 'w-28 h-40 text-xs',
    xl: 'w-36 h-52 text-sm',
  }[size];

  // Resolve active image based on 3-tier priority:
  // Priority 1: localCoverPath (if not null and hasn't failed)
  // Priority 2: externalCoverUrl (or legacy coverUrl as fallback)
  // Priority 3: Local Placeholder Image (if both are null/failed)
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
    } else {
      setExternalFailed(true);
    }
  };

  if (activeSrc) {
    return (
      <div
        id={`cover-${title.replace(/\s+/g, '-').slice(0, 20)}`}
        className={`relative shrink-0 overflow-hidden rounded-md shadow-md bg-stone-100 dark:bg-stone-800 ${sizeClasses} ${className}`}
      >
        <img
          src={activeSrc}
          alt={`Cover of ${title}`}
          referrerPolicy="no-referrer"
          onError={handleImageError}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          loading="lazy"
        />
        {/* Subtle physical book spine shadow */}
        <div className="absolute inset-y-0 left-0 w-1.5 bg-gradient-to-r from-black/30 to-transparent pointer-events-none" />
      </div>
    );
  }

  // Fallback realistic hardcover styling with foil typography
  return (
    <div
      id={`cover-spine-${title.replace(/\s+/g, '-').slice(0, 20)}`}
      className={`relative shrink-0 select-none overflow-hidden rounded-md shadow-md bg-gradient-to-br ${palette.bg} border ${palette.border} flex flex-col justify-between p-2 ${sizeClasses} ${className}`}
    >
      {/* Book spine simulated crease */}
      <div className="absolute inset-y-0 left-0 w-2 bg-gradient-to-r from-black/40 via-black/10 to-transparent pointer-events-none" />
      <div className="absolute inset-y-0 left-1 w-px bg-white/10 pointer-events-none" />

      {/* Decorative top corner */}
      <div className="flex items-center justify-between text-white/30 text-[9px]">
        <span className="truncate max-w-[85%] font-medium tracking-wider uppercase text-[8px] opacity-75">
          {author}
        </span>
        <BookIcon className="w-2.5 h-2.5 opacity-60" />
      </div>

      {/* Title in editorial serif */}
      <div className="my-auto text-center px-1">
        <h4 className={`font-editorial font-bold leading-tight line-clamp-3 ${palette.text}`}>
          {title}
        </h4>
      </div>

      {/* Bottom ornamental foil line */}
      <div className="w-full flex items-center justify-center gap-1 opacity-40 pt-1">
        <div className="h-px bg-white/40 flex-1" />
        <div className="w-1 h-1 rounded-full bg-amber-400" />
        <div className="h-px bg-white/40 flex-1" />
      </div>
    </div>
  );
};
