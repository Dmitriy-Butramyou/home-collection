import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Dices,
  ExternalLink,
  Filter,
  Loader2,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import {
  formatFieldValue,
  getAccentStyle,
  getCoverField,
  getPrimaryTitleField,
  renderCollectionIcon,
} from '../lib/collectionUi';
import {
  buildSlotReelStrip,
  computeWheelTargetRotation,
  getItemDisplayTitle,
  getPickerMode,
  pickRandomIndex,
} from '../lib/randomPicker';
import type { CollectionDetail, CollectionItem, ItemsResponse } from '../types';
import { CoverImage } from './CoverImage';
import { RandomChoiceSlotReel, type SlotReelItem } from './RandomChoiceSlotReel';
import { RandomChoiceWheel, type WheelSliceItem } from './RandomChoiceWheel';

export interface RandomPickerInitialFilters {
  q: string;
  fieldFilters: Record<string, string>;
  statusUserId: string;
  statusLabelId: string;
}

export interface RandomPickerModalProps {
  collection: CollectionDetail;
  initialItems: readonly CollectionItem[];
  initialFacets: Record<string, string[]>;
  initialFilters: RandomPickerInitialFilters;
  onClose: () => void;
  onOpenItem: (item: CollectionItem) => void;
}

export const RandomPickerModal: React.FC<RandomPickerModalProps> = ({
  collection,
  initialItems,
  initialFacets,
  initialFilters,
  onClose,
  onOpenItem,
}) => {
  // Independent in-modal filter state (seeded from workspace, never mutates workspace)
  const [searchInput, setSearchInput] = useState(initialFilters.q);
  const [debouncedQuery, setDebouncedQuery] = useState(initialFilters.q.trim());
  const [fieldFilters, setFieldFilters] = useState<Record<string, string>>(() => ({
    ...initialFilters.fieldFilters,
  }));
  const [statusUserId, setStatusUserId] = useState(initialFilters.statusUserId);
  const [statusLabelId, setStatusLabelId] = useState(initialFilters.statusLabelId);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Pool & facets state (seeded immediately to avoid initial loading flicker)
  const [poolItems, setPoolItems] = useState<CollectionItem[]>(() => [...initialItems]);
  const [facets, setFacets] = useState<Record<string, string[]>>(() => initialFacets);
  const [loadingPool, setLoadingPool] = useState(false);
  const [poolError, setPoolError] = useState<string | null>(null);

  // Session exclusions
  const [excludedIds, setExcludedIds] = useState<Set<string>>(() => new Set());

  // Spin & winner state
  const [wheelRotationDeg, setWheelRotationDeg] = useState(0);
  const [activeSlotStrip, setActiveSlotStrip] = useState<SlotReelItem[]>([]);
  const [slotWinnerIndex, setSlotWinnerIndex] = useState(0);
  const [spinKey, setSpinKey] = useState(0);
  const [isSpinning, setIsSpinning] = useState(false);
  const [winner, setWinner] = useState<CollectionItem | null>(null);
  const [winnerIndex, setWinnerIndex] = useState<number | null>(null);

  const reqIdRef = useRef(0);
  const isFirstFilterEffectRef = useRef(true);
  const wheelRotationDegRef = useRef(0);
  const pendingWinnerRef = useRef<CollectionItem | null>(null);
  const modeTransitionRafRef = useRef<number | null>(null);

  // Debounce in-modal search input
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 200);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Escape key dismissal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Cleanup pending requests and animation frames on unmount
  useEffect(() => {
    return () => {
      reqIdRef.current += 1;
      if (modeTransitionRafRef.current !== null) {
        window.cancelAnimationFrame(modeTransitionRafRef.current);
      }
    };
  }, []);

  const cancelModeTransitionRaf = useCallback(() => {
    if (modeTransitionRafRef.current !== null) {
      window.cancelAnimationFrame(modeTransitionRafRef.current);
      modeTransitionRafRef.current = null;
    }
  }, []);

  // Re-query items whenever in-modal filters change
  useEffect(() => {
    if (isFirstFilterEffectRef.current) {
      isFirstFilterEffectRef.current = false;
      return;
    }

    cancelModeTransitionRaf();
    pendingWinnerRef.current = null;
    setIsSpinning(false);
    setWinner(null);
    setWinnerIndex(null);
    setActiveSlotStrip([]);

    const reqId = ++reqIdRef.current;
    setLoadingPool(true);
    setPoolError(null);

    const params = new URLSearchParams();
    if (debouncedQuery) params.set('q', debouncedQuery);
    for (const [k, v] of Object.entries(fieldFilters)) {
      if (v) params.set(`filter_${k}`, v);
    }
    if (statusUserId) params.set('statusUserId', statusUserId);
    if (statusLabelId) params.set('statusLabelId', statusLabelId);
    params.set('pageSize', '500');

    apiRequest<ItemsResponse>(`/api/collections/${collection.id}/items?${params.toString()}`)
      .then((res) => {
        if (reqId !== reqIdRef.current) return;
        setPoolItems(res.items);
        setFacets(res.facets);
      })
      .catch((err) => {
        if (reqId !== reqIdRef.current) return;
        setPoolError(err instanceof ApiError ? err.message : 'Failed to load matching items.');
      })
      .finally(() => {
        if (reqId === reqIdRef.current) {
          setLoadingPool(false);
        }
      });
  }, [
    collection.id,
    debouncedQuery,
    fieldFilters,
    statusUserId,
    statusLabelId,
    cancelModeTransitionRaf,
  ]);

  const titleField = useMemo(() => getPrimaryTitleField(collection.fields), [collection.fields]);
  const coverField = useMemo(() => getCoverField(collection.fields), [collection.fields]);
  const accent = useMemo(() => getAccentStyle(collection.accentColor), [collection.accentColor]);

  const cardMetaFields = useMemo(
    () =>
      collection.fields.filter(
        (f) =>
          f.showOnCard &&
          f.fieldKey !== titleField?.fieldKey &&
          f.fieldKey !== coverField?.fieldKey &&
          f.fieldType !== 'image' &&
          f.fieldType !== 'currency'
      ),
    [collection.fields, titleField?.fieldKey, coverField?.fieldKey]
  );

  const hasStatusFilterControls =
    collection.statusTrackingEnabled &&
    collection.statusLabels.length > 0 &&
    collection.trackedMembers.length > 0;

  const populatedFilterableFields = useMemo(
    () =>
      collection.fields
        .filter((f) => f.isFilterable)
        .map((field) => {
          const options =
            field.fieldType === 'boolean'
              ? ['true', 'false']
              : facets[field.fieldKey]?.length
                ? facets[field.fieldKey]
                : field.options;
          return { field, options };
        })
        .filter(({ options }) => Boolean(options && options.length > 0)),
    [collection.fields, facets]
  );

  const activeFilterCount =
    (debouncedQuery ? 1 : 0) +
    Object.values(fieldFilters).filter(Boolean).length +
    (statusUserId ? 1 : 0) +
    (statusLabelId ? 1 : 0);
  const hasActiveFilters = activeFilterCount > 0;

  const eligibleItems = useMemo(
    () => poolItems.filter((it) => !excludedIds.has(it.id)),
    [poolItems, excludedIds]
  );

  const mode = getPickerMode(eligibleItems.length);

  const toSlotReelItem = useCallback(
    (item: CollectionItem): SlotReelItem => {
      const label = getItemDisplayTitle(item, titleField);
      let subtitle: string | undefined;
      for (const f of cardMetaFields) {
        const formatted = formatFieldValue(f, item.data[f.fieldKey]);
        if (formatted) {
          subtitle = formatted;
          break;
        }
      }
      const localCoverSrc = coverField ? item.localImages?.[coverField.fieldKey] : undefined;
      const rawCover = coverField ? item.data[coverField.fieldKey] : undefined;
      const fallbackCoverSrc =
        typeof rawCover === 'string' && rawCover.trim() ? rawCover.trim() : undefined;

      return {
        id: item.id,
        label,
        subtitle,
        localCoverSrc,
        fallbackCoverSrc,
      };
    },
    [titleField, coverField, cardMetaFields]
  );

  const wheelItems = useMemo<WheelSliceItem[]>(
    () =>
      eligibleItems.map((item) => ({
        id: item.id,
        label: getItemDisplayTitle(item, titleField),
      })),
    [eligibleItems, titleField]
  );

  const previewSlotStrip = useMemo<SlotReelItem[]>(
    () => eligibleItems.slice(0, 12).map(toSlotReelItem),
    [eligibleItems, toSlotReelItem]
  );

  const displayedSlotStrip = activeSlotStrip.length > 0 ? activeSlotStrip : previewSlotStrip;
  const displayedSlotWinnerIndex =
    activeSlotStrip.length > 0
      ? slotWinnerIndex
      : Math.min(2, Math.max(0, previewSlotStrip.length - 1));

  const startSpinOnPool = useCallback(
    (pool: readonly CollectionItem[], previousMode: 'wheel' | 'slot') => {
      if (pool.length === 0) return;
      cancelModeTransitionRaf();

      const nextMode = getPickerMode(pool.length);
      const idx = pickRandomIndex(pool.length);
      if (idx < 0 || idx >= pool.length) return;

      const selected = pool[idx];
      pendingWinnerRef.current = selected;
      setWinner(null);
      setWinnerIndex(idx);

      if (nextMode === 'wheel') {
        const extraSpins = 5 + pickRandomIndex(3);
        const jitter = (Math.random() - 0.5) * 0.6;
        const nextRot = computeWheelTargetRotation(
          wheelRotationDegRef.current,
          idx,
          pool.length,
          extraSpins,
          jitter
        );

        if (previousMode === 'slot') {
          // Allow RandomChoiceWheel to mount at current rotation before transitioning
          setIsSpinning(false);
          modeTransitionRafRef.current = window.requestAnimationFrame(() => {
            modeTransitionRafRef.current = window.requestAnimationFrame(() => {
              modeTransitionRafRef.current = null;
              wheelRotationDegRef.current = nextRot;
              setWheelRotationDeg(nextRot);
              setSpinKey((k) => k + 1);
              setIsSpinning(true);
            });
          });
        } else {
          wheelRotationDegRef.current = nextRot;
          setWheelRotationDeg(nextRot);
          setSpinKey((k) => k + 1);
          setIsSpinning(true);
        }
      } else {
        const { strip, winnerSlotIndex } = buildSlotReelStrip(pool, idx);
        setActiveSlotStrip(strip.map(toSlotReelItem));
        setSlotWinnerIndex(winnerSlotIndex);
        setSpinKey((k) => k + 1);
        setIsSpinning(true);
      }
    },
    [cancelModeTransitionRaf, toSlotReelItem]
  );

  const handleSpin = useCallback(() => {
    if (isSpinning || loadingPool || eligibleItems.length === 0) return;
    startSpinOnPool(eligibleItems, mode);
  }, [isSpinning, loadingPool, eligibleItems, mode, startSpinOnPool]);

  const handleExcludeAndSpinAgain = useCallback(() => {
    if (!winner || isSpinning || loadingPool) return;
    const remaining = eligibleItems.filter((it) => it.id !== winner.id);
    setExcludedIds((prev) => {
      const next = new Set(prev);
      next.add(winner.id);
      return next;
    });
    if (remaining.length === 0) {
      pendingWinnerRef.current = null;
      setWinner(null);
      setWinnerIndex(null);
      return;
    }
    if (remaining.length === 1) {
      cancelModeTransitionRaf();
      pendingWinnerRef.current = remaining[0];
      setActiveSlotStrip([]);
      setIsSpinning(false);
      setWinnerIndex(0);
      setWinner(remaining[0]);
      return;
    }
    startSpinOnPool(remaining, mode);
  }, [winner, isSpinning, loadingPool, eligibleItems, mode, startSpinOnPool, cancelModeTransitionRaf]);

  const handleRestoreExcluded = useCallback(() => {
    cancelModeTransitionRaf();
    pendingWinnerRef.current = null;
    setExcludedIds(new Set());
    setIsSpinning(false);
    setWinner(null);
    setWinnerIndex(null);
    setActiveSlotStrip([]);
  }, [cancelModeTransitionRaf]);

  const handleClearFilters = useCallback(() => {
    setSearchInput('');
    setDebouncedQuery('');
    setFieldFilters({});
    setStatusUserId('');
    setStatusLabelId('');
  }, []);

  const handleSpinComplete = useCallback(() => {
    setIsSpinning(false);
    if (pendingWinnerRef.current) {
      setWinner(pendingWinnerRef.current);
    }
  }, []);

  // Winner display helpers
  const winnerTitle = winner ? getItemDisplayTitle(winner, titleField) : '';
  const winnerLocalCover =
    winner && coverField ? winner.localImages?.[coverField.fieldKey] : undefined;
  const winnerRawCover = winner && coverField ? winner.data[coverField.fieldKey] : undefined;
  const winnerFallbackCover =
    typeof winnerRawCover === 'string' && winnerRawCover.trim() ? winnerRawCover.trim() : undefined;

  const winnerMetaChips = useMemo(() => {
    if (!winner) return [];
    const chips: Array<{ key: string; label: string; value: string }> = [];
    for (const f of cardMetaFields) {
      const formatted = formatFieldValue(f, winner.data[f.fieldKey]);
      if (formatted) {
        chips.push({ key: f.fieldKey, label: f.label, value: formatted });
        if (chips.length >= 3) break;
      }
    }
    return chips;
  }, [winner, cardMetaFields]);

  const poolCaption = useMemo(() => {
    const modeSuffix = mode === 'slot' && eligibleItems.length > 0 ? ' (slot reel)' : '';
    if (!hasActiveFilters && excludedIds.size === 0) {
      const unit = eligibleItems.length === 1 ? 'item' : 'items';
      return `Random pick from ${eligibleItems.length} ${unit}${modeSuffix}`;
    }
    return `Random pick from ${eligibleItems.length} of ${collection.itemCount} items${modeSuffix}`;
  }, [mode, hasActiveFilters, excludedIds.size, eligibleItems.length, collection.itemCount]);

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-950/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="random-picker-title"
        className="bg-[#faf7f2] border border-[#e6dccb] rounded-3xl shadow-2xl w-full max-w-xl max-h-[92vh] overflow-y-auto"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 sm:px-6 pt-5 pb-3 border-b border-[#e6dccb]/80">
          <div className="min-w-0">
            <h2
              id="random-picker-title"
              className="font-editorial text-2xl sm:text-3xl font-semibold text-[#2d2a26] leading-tight"
            >
              Choice Wheel
            </h2>
            <p className="text-xs sm:text-sm text-stone-500 mt-0.5 truncate">
              Pick something at random from {collection.name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Choice Wheel"
            className="p-2 rounded-xl text-stone-500 hover:text-stone-900 hover:bg-stone-200/60 transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 sm:px-6 py-4 space-y-4">
          {/* Collapsible Filter Toggle & Exclusions Pill Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen((o) => !o)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                filtersOpen || hasActiveFilters
                  ? 'bg-[#2d2a26] text-[#faf6ef] border-[#2d2a26]'
                  : 'bg-white/80 hover:bg-white text-stone-700 border-[#dfd5c3]'
              }`}
            >
              <Filter className="w-3.5 h-3.5 shrink-0" />
              <span>Filters</span>
              {activeFilterCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-amber-300 text-stone-950 text-[10px] font-bold tabular-nums leading-none">
                  {activeFilterCount}
                </span>
              )}
            </button>

            <div className="flex items-center gap-2">
              {loadingPool && (
                <span className="inline-flex items-center gap-1 text-xs text-stone-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Updating...
                </span>
              )}
              {excludedIds.size > 0 && (
                <button
                  type="button"
                  onClick={handleRestoreExcluded}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100/80 hover:bg-amber-200/80 border border-amber-300/80 text-amber-950 text-xs font-semibold transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3 shrink-0" />
                  <span>
                    {excludedIds.size} excluded · Restore all
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Collapsible In-Modal Filter Controls */}
          {filtersOpen && (
            <div className="bg-white/90 border border-[#e6dccb] rounded-2xl p-3 space-y-2.5">
              {/* Search input */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder={`Filter ${collection.name}...`}
                  aria-label={`Filter ${collection.name}`}
                  className="w-full pl-8 pr-8 py-1.5 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-800 focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:bg-white"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => setSearchInput('')}
                    aria-label="Clear filter search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-stone-400 hover:text-stone-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Dynamic field & status dropdowns */}
              <div className="flex flex-wrap items-center gap-2">
                {populatedFilterableFields.map(({ field, options }) => {
                  const currentVal = fieldFilters[field.fieldKey] || '';
                  return (
                    <select
                      key={field.fieldKey}
                      aria-label={`Filter by ${field.label}`}
                      value={currentVal}
                      onChange={(e) =>
                        setFieldFilters((prev) => ({
                          ...prev,
                          [field.fieldKey]: e.target.value,
                        }))
                      }
                      className={`px-2.5 py-1.5 rounded-xl border text-xs font-medium cursor-pointer focus:outline-none ${
                        currentVal
                          ? 'bg-[#2d2a26] text-white border-[#2d2a26]'
                          : 'bg-stone-50 text-stone-700 border-stone-200 hover:border-stone-300'
                      }`}
                    >
                      <option value="">{field.label}: All</option>
                      {options.map((opt) => (
                        <option key={opt} value={opt}>
                          {field.fieldType === 'boolean' ? (opt === 'true' ? 'Yes' : 'No') : opt}
                        </option>
                      ))}
                    </select>
                  );
                })}

                {hasStatusFilterControls && (
                  <>
                    <select
                      aria-label="Filter by member"
                      value={statusUserId}
                      onChange={(e) => setStatusUserId(e.target.value)}
                      className={`px-2.5 py-1.5 rounded-xl border text-xs font-medium cursor-pointer focus:outline-none ${
                        statusUserId
                          ? 'bg-amber-900 text-white border-amber-900'
                          : 'bg-amber-50/70 text-amber-900 border-amber-200'
                      }`}
                    >
                      <option value="">Any Member</option>
                      {collection.trackedMembers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.displayName}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label={`Filter by ${collection.statusTrackerName}`}
                      value={statusLabelId}
                      onChange={(e) => setStatusLabelId(e.target.value)}
                      className={`px-2.5 py-1.5 rounded-xl border text-xs font-medium cursor-pointer focus:outline-none ${
                        statusLabelId
                          ? 'bg-amber-900 text-white border-amber-900'
                          : 'bg-amber-50/70 text-amber-900 border-amber-200'
                      }`}
                    >
                      <option value="">{collection.statusTrackerName}: All</option>
                      {collection.statusLabels.map((l) =>
                        l.id ? (
                          <option key={l.id} value={l.id}>
                            {l.label}
                          </option>
                        ) : null
                      )}
                    </select>
                  </>
                )}

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleClearFilters}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                    Reset
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Inline Error Banner */}
          {poolError && (
            <div
              role="alert"
              className="rounded-2xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-medium text-rose-700"
            >
              {poolError}
            </div>
          )}

          {/* Adaptive Wheel / Slot Reel / Empty Pool Stage */}
          {eligibleItems.length === 0 ? (
            <div className="bg-white/80 border border-dashed border-[#d8cbb4] rounded-2xl p-8 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-stone-100 text-stone-500 flex items-center justify-center mx-auto">
                <Dices className="w-6 h-6" />
              </div>
              <p className="font-editorial text-xl font-semibold text-stone-900">
                No matching items to pick from
              </p>
              <p className="text-xs text-stone-500">
                {excludedIds.size > 0 && hasActiveFilters
                  ? 'Restore excluded items or adjust your filters to repopulate the picker.'
                  : excludedIds.size > 0
                    ? 'You have excluded all items in this pool.'
                    : 'Try adjusting or clearing your in-modal filters.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {excludedIds.size > 0 && (
                  <button
                    type="button"
                    onClick={handleRestoreExcluded}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Restore excluded items
                  </button>
                )}
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleClearFilters}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-stone-200/80 hover:bg-stone-200 text-stone-800 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    Clear filters
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="py-1">
              {mode === 'wheel' ? (
                <RandomChoiceWheel
                  items={wheelItems}
                  rotationDeg={wheelRotationDeg}
                  isSpinning={isSpinning}
                  spinKey={spinKey}
                  highlightedIndex={!isSpinning && winner ? winnerIndex : null}
                  onSpinComplete={handleSpinComplete}
                />
              ) : (
                <RandomChoiceSlotReel
                  strip={displayedSlotStrip}
                  winnerSlotIndex={displayedSlotWinnerIndex}
                  isSpinning={isSpinning}
                  spinKey={spinKey}
                  onSpinComplete={handleSpinComplete}
                />
              )}
            </div>
          )}

          {/* Primary SPIN CTA & Pool Caption */}
          <div className="flex flex-col items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleSpin}
              disabled={isSpinning || eligibleItems.length === 0 || loadingPool}
              className="bg-[#2d2a26] hover:bg-[#1f1d1a] disabled:opacity-50 disabled:cursor-not-allowed text-[#faf6ef] rounded-full px-10 py-3 text-sm font-bold tracking-[0.18em] uppercase shadow-md transition-colors cursor-pointer"
            >
              {isSpinning ? 'SPINNING...' : 'SPIN'}
            </button>
            <p className="text-xs text-stone-500 tabular-nums text-center">{poolCaption}</p>
          </div>

          {/* Winner Result Card */}
          {!isSpinning && winner && (
            <div
              aria-live="polite"
              className="bg-white border border-[#e6dccb] rounded-2xl p-4 shadow-sm space-y-3.5"
            >
              <div className="flex items-start gap-3.5">
                {winnerLocalCover || winnerFallbackCover ? (
                  <CoverImage
                    localSrc={winnerLocalCover}
                    fallbackSrc={winnerFallbackCover}
                    alt={winnerTitle}
                    className="w-14 h-20 rounded-xl object-cover shrink-0 border border-stone-200/80"
                    loading="eager"
                  />
                ) : (
                  <div
                    className={`w-14 h-20 rounded-xl flex items-center justify-center shrink-0 ${accent.iconBg} ${accent.iconText}`}
                  >
                    {renderCollectionIcon(collection.icon, 'w-6 h-6')}
                  </div>
                )}

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-amber-700">
                    <Sparkles className="w-3 h-3" />
                    Selected Pick
                  </div>
                  <h3 className="font-editorial text-xl font-semibold text-stone-900 leading-snug break-words">
                    {winnerTitle}
                  </h3>
                  {winnerMetaChips.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {winnerMetaChips.map((chip) => (
                        <span
                          key={chip.key}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-stone-100 border border-stone-200/80 text-[11px] text-stone-700 max-w-full truncate"
                        >
                          <span className="text-stone-400 font-medium">{chip.label}:</span>
                          <span className="font-semibold truncate">{chip.value}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => onOpenItem(winner)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2d2a26] hover:bg-[#1f1d1a] text-[#faf6ef] text-xs font-semibold transition-colors cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Item
                </button>
                <button
                  type="button"
                  onClick={handleSpin}
                  disabled={eligibleItems.length === 0 || loadingPool}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 disabled:opacity-50 text-stone-800 text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Dices className="w-3.5 h-3.5" />
                  Spin Again
                </button>
                {eligibleItems.length > 1 && (
                  <button
                    type="button"
                    onClick={handleExcludeAndSpinAgain}
                    disabled={loadingPool}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-stone-50 border border-stone-300 disabled:opacity-50 text-stone-700 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Exclude &amp; Spin Again
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
