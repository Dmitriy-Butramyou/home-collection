import React, { useCallback, useLayoutEffect, useRef } from 'react';
import { WHEEL_PALETTE } from '../lib/randomPicker';
import { CoverImage } from './CoverImage';

export interface SlotReelItem {
  id: string;
  label: string;
  subtitle?: string;
  localCoverSrc?: string;
  fallbackCoverSrc?: string;
}

export interface RandomChoiceSlotReelProps {
  strip: readonly SlotReelItem[];
  winnerSlotIndex: number;
  isSpinning: boolean;
  spinKey: number;
  onSpinComplete?: () => void;
}

const ROW_HEIGHT = 56;
const VISIBLE_ROWS = 5;
const CENTER_ROW_INDEX = 2;
const SPIN_DURATION_MS = 4000;
const SPIN_FALLBACK_MS = 4150;
const REDUCED_MOTION_FALLBACK_MS = 60;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const RandomChoiceSlotReel: React.FC<RandomChoiceSlotReelProps> = ({
  strip,
  winnerSlotIndex,
  isSpinning,
  spinKey,
  onSpinComplete,
}) => {
  const stripRef = useRef<HTMLDivElement | null>(null);
  const activeAnimationRef = useRef<Animation | null>(null);
  const completedSpinKeyRef = useRef<number>(0);
  const onSpinCompleteRef = useRef(onSpinComplete);
  onSpinCompleteRef.current = onSpinComplete;

  const targetTranslateY =
    strip.length > 0 && winnerSlotIndex >= 0
      ? -(winnerSlotIndex - CENTER_ROW_INDEX) * ROW_HEIGHT
      : 0;

  const reducedMotion = prefersReducedMotion();

  const notifyComplete = useCallback(() => {
    if (!isSpinning || spinKey <= 0) return;
    if (completedSpinKeyRef.current === spinKey) return;
    completedSpinKeyRef.current = spinKey;
    onSpinCompleteRef.current?.();
  }, [isSpinning, spinKey]);

  useLayoutEffect(() => {
    const el = stripRef.current;
    if (!el) return;

    const cancelActiveAnimation = () => {
      const existing = activeAnimationRef.current;
      if (existing) {
        existing.onfinish = null;
        existing.cancel();
        activeAnimationRef.current = null;
      }
    };

    if (!isSpinning) {
      cancelActiveAnimation();
      el.style.transition = '';
      el.style.transform = `translate3d(0, ${spinKey > 0 ? targetTranslateY : 0}px, 0)`;
      return;
    }

    if (spinKey <= 0 || completedSpinKeyRef.current === spinKey) {
      return;
    }

    cancelActiveAnimation();
    el.style.transition = '';

    if (reducedMotion) {
      el.style.transform = `translate3d(0, ${targetTranslateY}px, 0)`;

      const timerId = window.setTimeout(() => {
        notifyComplete();
      }, REDUCED_MOTION_FALLBACK_MS);

      return () => {
        window.clearTimeout(timerId);
      };
    }

    if (typeof el.animate === 'function') {
      el.style.transform = 'translate3d(0, 0px, 0)';

      const anim = el.animate(
        [
          { transform: 'translate3d(0, 0px, 0)' },
          { transform: `translate3d(0, ${targetTranslateY}px, 0)` },
        ],
        {
          duration: SPIN_DURATION_MS,
          easing: 'cubic-bezier(0.12, 0.88, 0.2, 1)',
          fill: 'forwards',
        }
      );
      activeAnimationRef.current = anim;

      let settled = false;
      const finishAnimation = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(fallbackTimerId);
        el.style.transform = `translate3d(0, ${targetTranslateY}px, 0)`;
        anim.onfinish = null;
        anim.cancel();
        if (activeAnimationRef.current === anim) {
          activeAnimationRef.current = null;
        }
        notifyComplete();
      };

      const fallbackTimerId = window.setTimeout(finishAnimation, SPIN_FALLBACK_MS);
      anim.onfinish = finishAnimation;

      return () => {
        settled = true;
        window.clearTimeout(fallbackTimerId);
        anim.onfinish = null;
        anim.cancel();
        if (activeAnimationRef.current === anim) {
          activeAnimationRef.current = null;
        }
      };
    }

    // Fallback when Web Animations API is unavailable
    el.style.transition = 'none';
    el.style.transform = 'translate3d(0, 0px, 0)';
    void el.offsetHeight;
    el.style.transition = `transform ${SPIN_DURATION_MS / 1000}s cubic-bezier(0.12, 0.88, 0.2, 1)`;
    el.style.transform = `translate3d(0, ${targetTranslateY}px, 0)`;

    const fallbackTimerId = window.setTimeout(() => {
      notifyComplete();
    }, SPIN_FALLBACK_MS);

    return () => {
      window.clearTimeout(fallbackTimerId);
      el.style.transition = '';
    };
  }, [isSpinning, spinKey, targetTranslateY, reducedMotion, notifyComplete]);

  return (
    <div
      className="w-full max-w-[420px] mx-auto rounded-3xl border-[6px] border-[#3b3831] bg-[#e8dec8] p-[3px] shadow-md select-none"
      role="region"
      aria-label="Random choice slot reel"
    >
      <div
        className="relative overflow-hidden rounded-[18px] bg-[#faf6ef] ring-1 ring-inset ring-[#3b3831]/20"
        style={{ height: `${ROW_HEIGHT * VISIBLE_ROWS}px` }}
      >
        {/* Scrolling reel strip */}
        <div
          ref={stripRef}
          className="will-change-transform"
          onTransitionEnd={(e) => {
            if (e.target === e.currentTarget && e.propertyName === 'transform') {
              notifyComplete();
            }
          }}
        >
          {strip.map((row, idx) => {
            const accent = WHEEL_PALETTE[idx % WHEEL_PALETTE.length];
            const hasCover = Boolean(row.localCoverSrc || row.fallbackCoverSrc);
            const coverLoading =
              idx < 6 || Math.abs(idx - winnerSlotIndex) <= 3 ? 'eager' : 'lazy';

            return (
              <div
                key={`${row.id}-${idx}`}
                className="h-[56px] px-5 flex items-center gap-3 border-b border-[#e8dec8]/70"
              >
                <span
                  className="w-1.5 h-8 rounded-full shrink-0"
                  style={{ backgroundColor: accent.bg }}
                  aria-hidden="true"
                />

                {hasCover && (
                  <div className="w-8 h-10 rounded-md overflow-hidden bg-stone-200/70 shrink-0 border border-[#e8dec8]">
                    <CoverImage
                      localSrc={row.localCoverSrc}
                      fallbackSrc={row.fallbackCoverSrc}
                      alt={row.label}
                      className="w-full h-full object-cover"
                      loading={coverLoading}
                    />
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[#2d2a26] truncate leading-tight">
                    {row.label}
                  </p>
                  {row.subtitle && (
                    <p className="text-xs text-stone-500 truncate mt-0.5 leading-tight">
                      {row.subtitle}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Top & bottom cream fade masks */}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-[84px] bg-gradient-to-b from-[#faf6ef] via-[#faf6ef]/75 to-transparent z-10"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[84px] bg-gradient-to-t from-[#faf6ef] via-[#faf6ef]/75 to-transparent z-10"
          aria-hidden="true"
        />

        {/* Highlighted center selection band with left/right inward pointers */}
        <div
          className="pointer-events-none absolute inset-x-0 top-[112px] h-[56px] border-y-2 border-[#3b3831]/80 bg-amber-50/35 z-20 flex items-center justify-between"
          aria-hidden="true"
        >
          <svg width="12" height="16" viewBox="0 0 12 16" className="shrink-0">
            <polygon points="0,1 11,8 0,15" fill="#3b3831" />
          </svg>
          <svg width="12" height="16" viewBox="0 0 12 16" className="shrink-0">
            <polygon points="12,1 1,8 12,15" fill="#3b3831" />
          </svg>
        </div>
      </div>
    </div>
  );
};
