import React from 'react';
import {
  Archive,
  BookOpen,
  Camera,
  Coffee,
  Dice5,
  Disc3,
  Film,
  Folder,
  Gamepad2,
  Gem,
  Heart,
  Layers,
  Music,
  Palette,
  Sparkles,
  Star,
  Watch,
  Wine,
} from 'lucide-react';
import type { CollectionField, StatusColor } from '../types';

export const COLLECTION_ICONS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'layers', label: 'Layers' },
  { id: 'book-open', label: 'Books' },
  { id: 'disc-3', label: 'Vinyl' },
  { id: 'dice-5', label: 'Games' },
  { id: 'film', label: 'Movies' },
  { id: 'music', label: 'Music' },
  { id: 'gamepad-2', label: 'Video Games' },
  { id: 'wine', label: 'Wine' },
  { id: 'camera', label: 'Cameras' },
  { id: 'watch', label: 'Watches' },
  { id: 'gem', label: 'Collectibles' },
  { id: 'palette', label: 'Art' },
  { id: 'coffee', label: 'Tea & Coffee' },
  { id: 'archive', label: 'Archive' },
  { id: 'sparkles', label: 'Curios' },
  { id: 'star', label: 'Favorites' },
];

export function renderCollectionIcon(icon: string, className = 'w-5 h-5'): React.ReactNode {
  switch (icon) {
    case 'book-open':
      return <BookOpen className={className} />;
    case 'disc-3':
      return <Disc3 className={className} />;
    case 'dice-5':
      return <Dice5 className={className} />;
    case 'film':
      return <Film className={className} />;
    case 'music':
      return <Music className={className} />;
    case 'gamepad-2':
      return <Gamepad2 className={className} />;
    case 'wine':
      return <Wine className={className} />;
    case 'camera':
      return <Camera className={className} />;
    case 'watch':
      return <Watch className={className} />;
    case 'gem':
      return <Gem className={className} />;
    case 'palette':
      return <Palette className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    case 'coffee':
      return <Coffee className={className} />;
    case 'archive':
      return <Archive className={className} />;
    case 'folder':
      return <Folder className={className} />;
    case 'heart':
      return <Heart className={className} />;
    case 'star':
      return <Star className={className} />;
    default:
      return <Layers className={className} />;
  }
}

export const ACCENT_STYLES: Record<
  StatusColor,
  {
    badgeBg: string;
    badgeText: string;
    badgeBorder: string;
    iconBg: string;
    iconText: string;
    dot: string;
    ring: string;
  }
> = {
  stone: {
    badgeBg: 'bg-stone-100',
    badgeText: 'text-stone-700',
    badgeBorder: 'border-stone-200',
    iconBg: 'bg-stone-100',
    iconText: 'text-stone-700',
    dot: 'bg-stone-400',
    ring: 'ring-stone-400',
  },
  amber: {
    badgeBg: 'bg-amber-50',
    badgeText: 'text-amber-800',
    badgeBorder: 'border-amber-200',
    iconBg: 'bg-amber-100/80',
    iconText: 'text-amber-800',
    dot: 'bg-amber-500',
    ring: 'ring-amber-400',
  },
  emerald: {
    badgeBg: 'bg-emerald-50',
    badgeText: 'text-emerald-800',
    badgeBorder: 'border-emerald-200',
    iconBg: 'bg-emerald-100/80',
    iconText: 'text-emerald-800',
    dot: 'bg-emerald-500',
    ring: 'ring-emerald-400',
  },
  sky: {
    badgeBg: 'bg-sky-50',
    badgeText: 'text-sky-800',
    badgeBorder: 'border-sky-200',
    iconBg: 'bg-sky-100/80',
    iconText: 'text-sky-800',
    dot: 'bg-sky-500',
    ring: 'ring-sky-400',
  },
  rose: {
    badgeBg: 'bg-rose-50',
    badgeText: 'text-rose-800',
    badgeBorder: 'border-rose-200',
    iconBg: 'bg-rose-100/80',
    iconText: 'text-rose-800',
    dot: 'bg-rose-500',
    ring: 'ring-rose-400',
  },
  violet: {
    badgeBg: 'bg-violet-50',
    badgeText: 'text-violet-800',
    badgeBorder: 'border-violet-200',
    iconBg: 'bg-violet-100/80',
    iconText: 'text-violet-800',
    dot: 'bg-violet-500',
    ring: 'ring-violet-400',
  },
};

export function getAccentStyle(color: string | undefined) {
  const key = (color || 'amber') as StatusColor;
  return ACCENT_STYLES[key] || ACCENT_STYLES.amber;
}

export function getPrimaryTitleField(fields: readonly CollectionField[]): CollectionField | null {
  return (
    fields.find((f) => f.fieldKey === 'name') ||
    fields.find((f) => f.fieldKey === 'album_title') ||
    fields.find((f) => f.fieldType === 'text') ||
    fields.find((f) => f.fieldType !== 'image') ||
    null
  );
}

export function getCoverField(fields: readonly CollectionField[]): CollectionField | null {
  return (
    fields.find((f) => f.fieldKey === 'cover' && f.fieldType === 'image') ||
    fields.find((f) => f.fieldType === 'image') ||
    null
  );
}

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatFieldValue(field: CollectionField, rawValue: unknown): string {
  if (rawValue === null || rawValue === undefined || rawValue === '') return '';
  switch (field.fieldType) {
    case 'currency': {
      const n = Number(rawValue);
      return Number.isFinite(n) ? formatCurrency(n) : String(rawValue);
    }
    case 'boolean':
      return rawValue ? 'Yes' : 'No';
    case 'date': {
      const str = String(rawValue);
      const parsed = new Date(`${str}T00:00:00Z`);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toLocaleDateString(undefined, {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
          timeZone: 'UTC',
        });
      }
      return str;
    }
    default:
      return String(rawValue);
  }
}
