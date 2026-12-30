import type { CollectionField, CollectionItem } from '../types';

export const WHEEL_MAX_ITEMS = 16;

export interface WheelSliceColor {
  bg: string;
  text: string;
}

export const WHEEL_PALETTE: readonly WheelSliceColor[] = [
  { bg: '#efe3cc', text: '#2d2a26' }, // warm cream
  { bg: '#8a9677', text: '#faf6ef' }, // sage green
  { bg: '#c99c52', text: '#faf6ef' }, // vintage ochre
  { bg: '#506270', text: '#faf6ef' }, // slate blue
  { bg: '#e3bfb1', text: '#2d2a26' }, // muted blush
  { bg: '#b85c3e', text: '#faf6ef' }, // terracotta
] as const;

export type PickerMode = 'wheel' | 'slot';

export interface SlotReelStripOptions {
  totalSlots?: number;
  targetIndex?: number;
  random?: () => number;
}

export interface SlotReelStripResult<T> {
  strip: T[];
  winnerSlotIndex: number;
}

export function getPickerMode(itemCount: number): PickerMode {
  return itemCount > WHEEL_MAX_ITEMS ? 'slot' : 'wheel';
}

export function getWheelSliceColors(count: number): WheelSliceColor[] {
  if (!Number.isFinite(count) || count <= 0) {
    return [];
  }
  const n = Math.floor(count);
  if (n <= 0) {
    return [];
  }
  if (n === 1) {
    return [WHEEL_PALETTE[0]];
  }

  const colors: WheelSliceColor[] = [];
  for (let i = 0; i < n; i += 1) {
    colors.push(WHEEL_PALETTE[i % WHEEL_PALETTE.length]);
  }

  // Wrap-around guard so the last slice never shares a color with slice 0
  if ((n - 1) % WHEEL_PALETTE.length === 0) {
    colors[n - 1] = WHEEL_PALETTE[1];
  }

  return colors;
}

export function pickRandomIndex(count: number, random?: () => number): number {
  if (!Number.isFinite(count) || Math.floor(count) <= 0) {
    return -1;
  }
  const n = Math.floor(count);
  if (n === 1) {
    return 0;
  }

  if (random) {
    const r = random();
    if (!Number.isFinite(r) || r <= 0) {
      return 0;
    }
    if (r >= 1) {
      return n - 1;
    }
    return Math.min(n - 1, Math.floor(r * n));
  }

  if (typeof globalThis.crypto?.getRandomValues === 'function' && n <= 0x100000000) {
    const limit = Math.floor(0x100000000 / n) * n;
    const buffer = new Uint32Array(1);
    let val = 0;
    do {
      globalThis.crypto.getRandomValues(buffer);
      val = buffer[0];
    } while (val >= limit);
    return val % n;
  }

  return Math.min(n - 1, Math.floor(Math.random() * n));
}

export function computeWheelTargetRotation(
  currentRotationDeg: number,
  winnerIndex: number,
  sliceCount: number,
  extraSpins = 6,
  jitterRatio = 0
): number {
  if (!Number.isFinite(sliceCount) || sliceCount <= 0) {
    return currentRotationDeg;
  }
  const safeSliceCount = Math.floor(sliceCount);
  if (safeSliceCount <= 0) {
    return currentRotationDeg;
  }

  const rawWinner = Number.isFinite(winnerIndex) ? Math.trunc(winnerIndex) : 0;
  const safeWinner = ((rawWinner % safeSliceCount) + safeSliceCount) % safeSliceCount;
  const sliceAngle = 360 / safeSliceCount;
  const clampedJitter = Math.max(-0.3, Math.min(0.3, Number.isFinite(jitterRatio) ? jitterRatio : 0));

  const targetLocalDeg = (safeWinner + 0.5 + clampedJitter) * sliceAngle;
  const desiredMod = ((360 - (targetLocalDeg % 360)) % 360 + 360) % 360;
  const currentMod = ((currentRotationDeg % 360) + 360) % 360;
  const deltaToTarget = (desiredMod - currentMod + 360) % 360;
  const spins = Math.max(1, Math.floor(Number.isFinite(extraSpins) ? extraSpins : 6));

  return currentRotationDeg + spins * 360 + deltaToTarget;
}

export function buildSlotReelStrip<T>(
  items: readonly T[],
  winnerIndex: number,
  options?: SlotReelStripOptions
): SlotReelStripResult<T> {
  if (items.length === 0) {
    return { strip: [], winnerSlotIndex: -1 };
  }

  const rawTotal = options?.totalSlots;
  const safeTotal = Math.max(
    5,
    Math.floor(typeof rawTotal === 'number' && Number.isFinite(rawTotal) ? rawTotal : 42)
  );
  const rawTarget = options?.targetIndex;
  const winnerSlotIndex = Math.min(
    Math.max(
      0,
      Math.floor(typeof rawTarget === 'number' && Number.isFinite(rawTarget) ? rawTarget : 36)
    ),
    safeTotal - 1
  );

  const rawWinner = Number.isFinite(winnerIndex) ? Math.trunc(winnerIndex) : 0;
  const safeWinner = ((rawWinner % items.length) + items.length) % items.length;

  if (items.length === 1) {
    return {
      strip: Array.from({ length: safeTotal }, () => items[0]),
      winnerSlotIndex,
    };
  }

  if (items.length === 2) {
    const strip = Array.from({ length: safeTotal }, (_, slot) => {
      const idx = (safeWinner + Math.abs(slot - winnerSlotIndex)) % 2;
      return items[idx];
    });
    return { strip, winnerSlotIndex };
  }

  const strip: T[] = [];
  let prevIdx = -1;

  for (let slot = 0; slot < safeTotal; slot += 1) {
    let chosenIdx: number;

    if (slot === winnerSlotIndex) {
      chosenIdx = safeWinner;
    } else {
      const candidates: number[] = [];
      for (let idx = 0; idx < items.length; idx += 1) {
        if (slot > 0 && idx === prevIdx) {
          continue;
        }
        if (slot === winnerSlotIndex - 1 && idx === safeWinner) {
          continue;
        }
        candidates.push(idx);
      }
      const picked = pickRandomIndex(candidates.length, options?.random);
      chosenIdx = candidates[picked];
    }

    strip.push(items[chosenIdx]);
    prevIdx = chosenIdx;
  }

  return { strip, winnerSlotIndex };
}

export function truncateWheelLabel(label: string, maxChars = 18): string {
  const trimmed = label.trim();
  if (!trimmed) {
    return '';
  }

  const limit = Math.max(1, Math.floor(Number.isFinite(maxChars) ? maxChars : 18));
  if (trimmed.length <= limit) {
    return trimmed;
  }
  if (limit === 1) {
    return '…';
  }
  return `${trimmed.slice(0, limit - 1).trimEnd()}…`;
}

export function getItemDisplayTitle(
  item: CollectionItem,
  titleField: CollectionField | null
): string {
  if (titleField) {
    const raw = item.data[titleField.fieldKey];
    if (raw !== null && raw !== undefined) {
      const str = String(raw).trim();
      if (str) {
        return str;
      }
    }
  }
  return 'Untitled Item';
}
