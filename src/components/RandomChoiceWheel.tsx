import React, { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { Dice5 } from 'lucide-react';
import { getWheelSliceColors, truncateWheelLabel } from '../lib/randomPicker';

export interface WheelSliceItem {
  id: string;
  label: string;
}

export interface RandomChoiceWheelProps {
  items: readonly WheelSliceItem[];
  rotationDeg: number;
  isSpinning: boolean;
  spinKey: number;
  highlightedIndex?: number | null;
  onSpinComplete?: () => void;
}

const CX = 200;
const CY = 200;
const DISC_RADIUS = 172;
const SPIN_DURATION_MS = 4200;
const SPIN_FALLBACK_MS = 4350;
const REDUCED_MOTION_FALLBACK_MS = 80;

function polarToCartesian(cx: number, cy: number, radius: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad),
  };
}

function buildWedgePath(startAngle: number, endAngle: number, radius: number): string {
  const start = polarToCartesian(CX, CY, radius, startAngle);
  const end = polarToCartesian(CX, CY, radius, endAngle);
  const largeArcFlag = endAngle - startAngle > 180 ? 1 : 0;
  return [
    `M ${CX} ${CY}`,
    `L ${start.x.toFixed(3)} ${start.y.toFixed(3)}`,
    `A ${radius} ${radius} 0 ${largeArcFlag} 1 ${end.x.toFixed(3)} ${end.y.toFixed(3)}`,
    'Z',
  ].join(' ');
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const RIM_TICKS = Array.from({ length: 12 }, (_, idx) => {
  const pt = polarToCartesian(CX, CY, 176, idx * 30);
  return { idx, x: pt.x, y: pt.y };
});

export const RandomChoiceWheel: React.FC<RandomChoiceWheelProps> = ({
  items,
  rotationDeg,
  isSpinning,
  spinKey,
  highlightedIndex = null,
  onSpinComplete,
}) => {
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const currentRenderedDegRef = useRef<number>(isSpinning ? 0 : rotationDeg);
  const activeAnimationRef = useRef<Animation | null>(null);
  const completedSpinKeyRef = useRef<number>(0);
  const onSpinCompleteRef = useRef(onSpinComplete);
  onSpinCompleteRef.current = onSpinComplete;

  const reducedMotion = prefersReducedMotion();

  const notifyComplete = useCallback(() => {
    if (!isSpinning || spinKey <= 0) return;
    if (completedSpinKeyRef.current === spinKey) return;
    completedSpinKeyRef.current = spinKey;
    onSpinCompleteRef.current?.();
  }, [isSpinning, spinKey]);

  useLayoutEffect(() => {
    const el = wheelRef.current;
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
      el.style.transform = `rotate(${rotationDeg}deg)`;
      currentRenderedDegRef.current = rotationDeg;
      return;
    }

    if (spinKey <= 0 || completedSpinKeyRef.current === spinKey) {
      return;
    }

    cancelActiveAnimation();
    el.style.transition = '';

    const fromDeg = currentRenderedDegRef.current;
    const toDeg = rotationDeg;

    if (reducedMotion) {
      el.style.transform = `rotate(${toDeg}deg)`;
      currentRenderedDegRef.current = toDeg;

      const timerId = window.setTimeout(() => {
        notifyComplete();
      }, REDUCED_MOTION_FALLBACK_MS);

      return () => {
        window.clearTimeout(timerId);
      };
    }

    if (typeof el.animate === 'function') {
      el.style.transform = `rotate(${fromDeg}deg)`;

      const anim = el.animate(
        [
          { transform: `rotate(${fromDeg}deg)` },
          { transform: `rotate(${toDeg}deg)` },
        ],
        {
          duration: SPIN_DURATION_MS,
          easing: 'cubic-bezier(0.12, 0.85, 0.18, 1)',
          fill: 'forwards',
        }
      );
      activeAnimationRef.current = anim;

      let settled = false;
      const finishAnimation = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(fallbackTimerId);
        el.style.transform = `rotate(${toDeg}deg)`;
        currentRenderedDegRef.current = toDeg;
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
    el.style.transform = `rotate(${fromDeg}deg)`;
    void el.offsetHeight;
    el.style.transition = `transform ${SPIN_DURATION_MS / 1000}s cubic-bezier(0.12, 0.85, 0.18, 1)`;
    el.style.transform = `rotate(${toDeg}deg)`;
    currentRenderedDegRef.current = toDeg;

    const fallbackTimerId = window.setTimeout(() => {
      notifyComplete();
    }, SPIN_FALLBACK_MS);

    return () => {
      window.clearTimeout(fallbackTimerId);
      el.style.transition = '';
    };
  }, [isSpinning, spinKey, rotationDeg, reducedMotion, notifyComplete]);

  const colors = useMemo(() => getWheelSliceColors(items.length), [items.length]);

  const { fontSize, maxChars, labelRadius } = useMemo(() => {
    if (items.length <= 6) {
      return { fontSize: 13, maxChars: 18, labelRadius: 110 };
    }
    if (items.length <= 10) {
      return { fontSize: 11.5, maxChars: 15, labelRadius: 112 };
    }
    return { fontSize: 10, maxChars: 12, labelRadius: 114 };
  }, [items.length]);

  const sliceAngle = items.length > 0 ? 360 / items.length : 360;
  const activeHighlightIndex =
    !isSpinning &&
    highlightedIndex !== null &&
    highlightedIndex >= 0 &&
    highlightedIndex < items.length
      ? highlightedIndex
      : null;

  return (
    <div
      className="relative w-full max-w-[340px] sm:max-w-[380px] aspect-square mx-auto select-none"
      role="img"
      aria-label={`Choice wheel with ${items.length} ${items.length === 1 ? 'item' : 'items'}`}
    >
      {/* Stationary vintage double outer rim */}
      <svg
        viewBox="0 0 400 400"
        className="absolute inset-0 w-full h-full drop-shadow-md"
        aria-hidden="true"
      >
        <circle cx={CX} cy={CY} r={190} fill="#3b3831" stroke="#3b3831" strokeWidth={2} />
        <circle cx={CX} cy={CY} r={180} fill="#e8dec8" stroke="#3b3831" strokeWidth={1.5} />
        {RIM_TICKS.map((tick) => (
          <circle
            key={tick.idx}
            cx={tick.x}
            cy={tick.y}
            r={1.6}
            fill="#3b3831"
            fillOpacity={0.45}
          />
        ))}
        <circle cx={CX} cy={CY} r={DISC_RADIUS} fill="#efe3cc" stroke="#3b3831" strokeWidth={1.5} />
      </svg>

      {/* Rotating wheel disc + slice labels */}
      <div
        ref={wheelRef}
        className="absolute inset-0 w-full h-full will-change-transform"
        style={{ transformOrigin: '50% 50%' }}
        onTransitionEnd={(e) => {
          if (e.target === e.currentTarget && e.propertyName === 'transform') {
            notifyComplete();
          }
        }}
      >
        <svg viewBox="0 0 400 400" className="w-full h-full overflow-visible">
          {items.length === 1 ? (
            <g>
              <circle
                cx={CX}
                cy={CY}
                r={DISC_RADIUS}
                fill={colors[0]?.bg ?? '#efe3cc'}
                stroke="#3b3831"
                strokeWidth={1.25}
              />
              {activeHighlightIndex === 0 && (
                <circle
                  cx={CX}
                  cy={CY}
                  r={DISC_RADIUS - 2}
                  fill="none"
                  stroke="#faf6ef"
                  strokeWidth={3.5}
                />
              )}
              <text
                x={CX}
                y={108}
                fill={colors[0]?.text ?? '#2d2a26'}
                fontSize={14}
                fontWeight={600}
                textAnchor="middle"
                dominantBaseline="central"
                style={{ fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif" }}
              >
                {truncateWheelLabel(items[0].label, 22)}
              </text>
            </g>
          ) : (
            <g>
              {items.map((item, i) => {
                const startAngle = i * sliceAngle;
                const endAngle = (i + 1) * sliceAngle;
                const midAngle = (i + 0.5) * sliceAngle;
                const color = colors[i] ?? { bg: '#efe3cc', text: '#2d2a26' };
                const labelPos = polarToCartesian(CX, CY, labelRadius, midAngle);
                const textRotation = midAngle < 180 ? midAngle - 90 : midAngle + 90;
                const isHighlighted = activeHighlightIndex === i;

                return (
                  <g key={`${item.id}-${i}`}>
                    <path
                      d={buildWedgePath(startAngle, endAngle, DISC_RADIUS)}
                      fill={color.bg}
                      stroke="#3b3831"
                      strokeWidth={1.25}
                      strokeLinejoin="round"
                    />
                    <text
                      x={labelPos.x}
                      y={labelPos.y}
                      fill={color.text}
                      fontSize={fontSize}
                      fontWeight={isHighlighted ? 700 : 600}
                      textAnchor="middle"
                      dominantBaseline="central"
                      transform={`rotate(${textRotation.toFixed(3)}, ${labelPos.x.toFixed(3)}, ${labelPos.y.toFixed(3)})`}
                      style={{ fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif" }}
                    >
                      {truncateWheelLabel(item.label, maxChars)}
                    </text>
                  </g>
                );
              })}

              {activeHighlightIndex !== null && (
                <path
                  d={buildWedgePath(
                    activeHighlightIndex * sliceAngle,
                    (activeHighlightIndex + 1) * sliceAngle,
                    DISC_RADIUS - 1.5
                  )}
                  fill="none"
                  stroke="#faf6ef"
                  strokeWidth={3.5}
                  strokeLinejoin="round"
                  pointerEvents="none"
                />
              )}
            </g>
          )}
        </svg>
      </div>

      {/* Stationary 12 o'clock pointer & center medallion */}
      <svg
        viewBox="0 0 400 400"
        className="pointer-events-none absolute inset-0 w-full h-full"
        aria-hidden="true"
      >
        {/* Top downward triangular pointer at x = 200 */}
        <polygon
          points="186,4 214,4 200,37"
          fill="#3b3831"
          stroke="#faf6ef"
          strokeWidth={2.5}
          strokeLinejoin="round"
        />
        <circle cx={CX} cy={13} r={3} fill="#e8dec8" />

        {/* Center medallion */}
        <circle
          cx={CX}
          cy={CY}
          r={30}
          fill="#faf6ef"
          stroke="#3b3831"
          strokeWidth={3.5}
        />
        <circle
          cx={CX}
          cy={CY}
          r={24.5}
          fill="none"
          stroke="#e8dec8"
          strokeWidth={1.5}
        />
      </svg>

      {/* Stationary center medallion Dice5 icon */}
      <div
        className="pointer-events-none absolute inset-0 flex items-center justify-center"
        aria-hidden="true"
      >
        <Dice5 className="w-6 h-6 sm:w-7 sm:h-7 text-[#3b3831]" strokeWidth={2} />
      </div>
    </div>
  );
};
