import React, { useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, CircleDashed, Clock, Loader2 } from 'lucide-react';
import {
  getAccentStyle,
  getCoverField,
  getPrimaryTitleField,
  renderCollectionIcon,
} from '../lib/collectionUi';
import { getSecondarySubtitle } from '../lib/statusProgress';
import type {
  CollectionDetail,
  CollectionItem,
  CollectionStatusOverview,
  StatusLabel,
} from '../types';
import { CoverImage } from './CoverImage';

export interface StatusProgressDashboardProps {
  collection: CollectionDetail;
  statusOverview: CollectionStatusOverview;
  activeMemberId: string;
  selectedStatusLabelId: string;
  selectedStatusUserId: string;
  filteredTotal: number;
  totalUnfiltered: number;
  hasActiveFilters: boolean;
  onSelectMember: (userId: string) => void;
  onSelectQuickFilter: (statusLabelId: string) => void;
  onOpenItem: (item: CollectionItem) => void;
  onQuickFinish: (item: CollectionItem, completedLabelId: string) => Promise<void>;
}

type PersistedStatusLabel = StatusLabel & { id: string };

function formatTrackerProgressTitle(trackerName: string): string {
  const trimmed = trackerName.trim();
  if (!trimmed || /^status$/i.test(trimmed)) {
    return 'Progress';
  }
  if (/\s+status$/i.test(trimmed)) {
    return trimmed.replace(/\s+status$/i, ' Progress');
  }
  if (/\bprogress$/i.test(trimmed)) {
    return trimmed;
  }
  return `${trimmed} Progress`;
}

function formatMemberHeroTitle(displayName: string, trackerName: string): string {
  const trackerTitle = formatTrackerProgressTitle(trackerName);
  const name = displayName.trim();
  if (!name) return trackerTitle;
  if (name.toLowerCase() === 'you') {
    return `Your ${trackerTitle}`;
  }
  return `${name}'s ${trackerTitle}`;
}

export const StatusProgressDashboard: React.FC<StatusProgressDashboardProps> = ({
  collection,
  statusOverview,
  activeMemberId,
  selectedStatusLabelId,
  selectedStatusUserId,
  filteredTotal,
  totalUnfiltered,
  hasActiveFilters,
  onSelectMember,
  onSelectQuickFilter,
  onOpenItem,
  onQuickFinish,
}) => {
  const [finishingIds, setFinishingIds] = useState<Record<string, boolean>>({});

  const sortedLabels = useMemo(
    () =>
      [...collection.statusLabels]
        .filter((l): l is PersistedStatusLabel => Boolean(l.id))
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [collection.statusLabels]
  );

  const labelById = useMemo(() => {
    const map = new Map<string, PersistedStatusLabel>();
    for (const label of sortedLabels) {
      map.set(label.id, label);
    }
    return map;
  }, [sortedLabels]);

  const completedLabel = statusOverview.completedLabelId
    ? labelById.get(statusOverview.completedLabelId) ?? null
    : null;
  const inProgressLabel = statusOverview.inProgressLabelId
    ? labelById.get(statusOverview.inProgressLabelId) ?? null
    : null;
  const backlogLabel = statusOverview.backlogLabelId
    ? labelById.get(statusOverview.backlogLabelId) ?? null
    : null;

  const orderedPillLabels = useMemo(() => {
    const result: PersistedStatusLabel[] = [];
    const seen = new Set<string>();
    const addIfMissing = (label: PersistedStatusLabel | null) => {
      if (label && !seen.has(label.id)) {
        seen.add(label.id);
        result.push(label);
      }
    };
    addIfMissing(backlogLabel);
    addIfMissing(inProgressLabel);
    addIfMissing(completedLabel);
    for (const label of sortedLabels) {
      addIfMissing(label);
    }
    return result;
  }, [backlogLabel, inProgressLabel, completedLabel, sortedLabels]);

  const titleField = useMemo(() => getPrimaryTitleField(collection.fields), [collection.fields]);
  const coverField = useMemo(() => getCoverField(collection.fields), [collection.fields]);

  // Guest privacy & empty state guard
  if (!collection.statusTrackingEnabled || !statusOverview || statusOverview.members.length === 0) {
    return null;
  }

  const activeMember =
    statusOverview.members.find((m) => m.userId === activeMemberId) ?? statusOverview.members[0];
  if (!activeMember) return null;

  const isShared = statusOverview.members.length > 1;
  const totalItems = activeMember.totalItems;
  const completedCount = completedLabel ? (activeMember.countsByLabelId[completedLabel.id] ?? 0) : 0;
  const inProgressCount = inProgressLabel
    ? (activeMember.countsByLabelId[inProgressLabel.id] ?? 0)
    : 0;
  const backlogCount = backlogLabel ? (activeMember.countsByLabelId[backlogLabel.id] ?? 0) : 0;

  const completionPct = totalItems > 0 ? Math.round((completedCount / totalItems) * 100) : 0;
  const progressWidthPct = totalItems > 0 ? Math.min(100, (completedCount / totalItems) * 100) : 0;

  const memberInitial = (activeMember.displayName || activeMember.username || '?').trim().slice(0, 1);
  const heroTitle = formatMemberHeroTitle(
    activeMember.displayName || activeMember.username,
    collection.statusTrackerName
  );
  const accent = getAccentStyle(collection.accentColor);
  const isBookCollection = collection.icon === 'book-open';

  const isLabelActive = (labelId: string): boolean =>
    selectedStatusLabelId === labelId &&
    (selectedStatusUserId === '' || selectedStatusUserId === activeMember.userId);

  const metricTiles: Array<{
    key: 'completed' | 'inProgress' | 'backlog';
    labelId: string;
    label: string;
    count: number;
    caption: React.ReactNode;
    surfaceClass: string;
    borderClass: string;
    labelClass: string;
    captionClass: string;
    icon: React.ReactNode;
  }> = [];

  if (completedLabel) {
    metricTiles.push({
      key: 'completed',
      labelId: completedLabel.id,
      label: completedLabel.label,
      count: completedCount,
      caption: (
        <>
          <span className="sm:hidden">{completionPct}%</span>
          <span className="hidden sm:inline">{completionPct}% of library</span>
        </>
      ),
      surfaceClass: 'bg-emerald-50/70 hover:bg-emerald-50',
      borderClass: 'border-emerald-200/80',
      labelClass: 'text-emerald-900',
      captionClass: 'text-emerald-800/80',
      icon: <CheckCircle2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-700 shrink-0" />,
    });
  }

  if (inProgressLabel) {
    metricTiles.push({
      key: 'inProgress',
      labelId: inProgressLabel.id,
      label: inProgressLabel.label,
      count: inProgressCount,
      caption: 'in progress',
      surfaceClass: 'bg-amber-50/70 hover:bg-amber-50',
      borderClass: 'border-amber-200/80',
      labelClass: 'text-amber-900',
      captionClass: 'text-amber-800/80',
      icon: isBookCollection ? (
        <BookOpen className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-700 shrink-0" />
      ) : (
        <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-700 shrink-0" />
      ),
    });
  }

  if (backlogLabel) {
    metricTiles.push({
      key: 'backlog',
      labelId: backlogLabel.id,
      label: backlogLabel.label,
      count: backlogCount,
      caption: 'remaining',
      surfaceClass: 'bg-stone-50 hover:bg-stone-100/80',
      borderClass: 'border-stone-200/80',
      labelClass: 'text-stone-700',
      captionClass: 'text-stone-500',
      icon: <CircleDashed className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-stone-600 shrink-0" />,
    });
  }

  const metricGridColsClass =
    metricTiles.length >= 3
      ? 'grid-cols-3'
      : metricTiles.length === 2
        ? 'grid-cols-2'
        : 'grid-cols-1';

  const handleQuickFinishClick = async (
    e: React.MouseEvent,
    item: CollectionItem,
    targetCompletedLabelId: string
  ) => {
    e.stopPropagation();
    if (finishingIds[item.id]) return;
    setFinishingIds((prev) => ({ ...prev, [item.id]: true }));
    try {
      await onQuickFinish(item, targetCompletedLabelId);
    } finally {
      setFinishingIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  };

  const inProgressHeading = inProgressLabel
    ? /^currently\b/i.test(inProgressLabel.label.trim())
      ? inProgressLabel.label.trim()
      : `Currently ${inProgressLabel.label.trim()}`
    : '';

  const finishButtonLabel = completedLabel
    ? /finish|complet|done/i.test(completedLabel.label)
      ? 'Finish'
      : completedLabel.label
    : 'Finish';

  return (
    <section aria-label="Collection progress dashboard" className="space-y-5">
      {/* 1. Progress Hero Card */}
      <div className="bg-white border border-stone-200/90 rounded-3xl p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          {/* Left: Active Member Identity & Switcher */}
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              aria-hidden="true"
              className="w-11 h-11 rounded-2xl bg-stone-900 text-amber-300 font-bold text-base flex items-center justify-center uppercase shrink-0"
            >
              {memberInitial}
            </div>

            <div className="min-w-0">
              <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-stone-900 leading-tight">
                {heroTitle}
              </h2>
              <p className="text-xs sm:text-sm text-stone-500 mt-0.5">
                {isShared ? 'Shared family progress tracker' : 'Personal progress tracker'}
              </p>

              {isShared && (
                <div
                  role="group"
                  aria-label="Select tracked member"
                  className="flex flex-wrap items-center gap-1.5 mt-2.5"
                >
                  {statusOverview.members.map((member) => {
                    const isActiveMember = member.userId === activeMember.userId;
                    return (
                      <button
                        key={member.userId}
                        type="button"
                        aria-pressed={isActiveMember}
                        onClick={() => onSelectMember(member.userId)}
                        className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-900/40 focus-visible:ring-offset-1 ${
                          isActiveMember
                            ? 'bg-stone-900 text-white shadow-2xs'
                            : 'bg-stone-100 hover:bg-stone-200/80 text-stone-700'
                        }`}
                      >
                        {member.displayName}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right: Status Metric Tiles */}
          {metricTiles.length > 0 && (
            <div className={`grid gap-2 sm:gap-3 ${metricGridColsClass} lg:min-w-[380px]`}>
              {metricTiles.map((tile) => {
                const active = isLabelActive(tile.labelId);
                return (
                  <button
                    key={tile.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onSelectQuickFilter(active ? '' : tile.labelId)}
                    className={`min-w-0 text-left rounded-2xl border px-2 py-2.5 sm:px-3.5 sm:py-3 transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-900/40 ${tile.surfaceClass} ${
                      active
                        ? 'ring-2 ring-stone-900/20 border-stone-900'
                        : tile.borderClass
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 sm:gap-1.5">
                      <span className={`text-[10px] sm:text-xs font-semibold leading-tight truncate ${tile.labelClass}`}>
                        {tile.label}
                      </span>
                      {tile.icon}
                    </div>
                    <div className="text-2xl sm:text-3xl font-bold text-stone-900 tabular-nums leading-none mt-2">
                      {tile.count}
                    </div>
                    <div className={`text-[10px] sm:text-[11px] font-medium leading-tight mt-1 truncate ${tile.captionClass}`}>
                      {tile.caption}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Bottom Row: Completion Progress Bar */}
        {completedLabel && (
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-stone-700">Collection Completion Progress</span>
              <span className="font-semibold text-stone-600 tabular-nums">
                {completedCount} / {totalItems} items ({completionPct}%)
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Collection completion progress"
              aria-valuenow={completionPct}
              aria-valuemin={0}
              aria-valuemax={100}
              className="w-full h-2.5 rounded-full bg-stone-100 overflow-hidden"
            >
              <div
                className="h-full bg-gradient-to-r from-emerald-600 to-emerald-500 rounded-full transition-all duration-500"
                style={{ width: `${progressWidthPct}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* 2. Currently In Progress Section */}
      {inProgressLabel && activeMember.inProgressItems.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {isBookCollection ? (
                <BookOpen className="w-4 h-4 text-amber-700 shrink-0" />
              ) : (
                <Clock className="w-4 h-4 text-amber-700 shrink-0" />
              )}
              <h3 className="text-sm font-bold text-stone-900 truncate">
                {inProgressHeading} ({inProgressCount})
              </h3>
            </div>

            {inProgressCount > activeMember.inProgressItems.length && (
              <button
                type="button"
                onClick={() => onSelectQuickFilter(inProgressLabel.id)}
                className="text-xs font-semibold text-amber-800 hover:text-amber-950 hover:underline shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/40 rounded-md px-1"
              >
                View all {inProgressCount}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {activeMember.inProgressItems.map((item) => {
              const titleText =
                (titleField && item.data[titleField.fieldKey]
                  ? String(item.data[titleField.fieldKey]).trim()
                  : '') || 'Untitled Item';
              const subtitle = getSecondarySubtitle(item, collection.fields, titleField?.fieldKey);
              const coverUrl =
                coverField && typeof item.data[coverField.fieldKey] === 'string'
                  ? String(item.data[coverField.fieldKey])
                  : '';
              const localCoverUrl =
                coverField && item.localImages?.[coverField.fieldKey]
                  ? item.localImages[coverField.fieldKey]
                  : undefined;
              const isFinishing = Boolean(finishingIds[item.id]);

              return (
                <div
                  key={item.id}
                  onClick={() => onOpenItem(item)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenItem(item);
                    }
                  }}
                  className="bg-white border border-amber-200/80 hover:border-amber-300 rounded-2xl p-3 shadow-2xs hover:shadow-sm transition-all flex items-center gap-3 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40"
                >
                  {/* Cover Thumbnail */}
                  <div className="w-12 h-16 rounded-xl overflow-hidden bg-stone-50 border border-stone-200/60 p-0.5 shrink-0 flex items-center justify-center">
                    {localCoverUrl || coverUrl ? (
                      <CoverImage
                        localSrc={localCoverUrl}
                        fallbackSrc={coverUrl}
                        alt={titleText}
                        loading="lazy"
                        className="max-w-full max-h-full w-auto h-auto object-contain rounded-md"
                      />
                    ) : (
                      <div className={`${accent.iconText} opacity-60`}>
                        {renderCollectionIcon(collection.icon, 'w-5 h-5')}
                      </div>
                    )}
                  </div>

                  {/* Title & Subtitle */}
                  <div className="flex-1 min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 bg-amber-50 border border-amber-200/70 px-1.5 py-0.5 rounded-md inline-block">
                      {inProgressLabel.label}
                    </span>
                    <p className="text-sm font-semibold text-stone-900 truncate mt-1">{titleText}</p>
                    {subtitle && (
                      <p className="text-xs text-stone-500 truncate">{subtitle}</p>
                    )}
                  </div>

                  {/* Quick Finish Button */}
                  {collection.canEdit && completedLabel && (
                    <button
                      type="button"
                      disabled={isFinishing}
                      onClick={(e) => handleQuickFinishClick(e, item, completedLabel.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.stopPropagation();
                        }
                      }}
                      aria-label={`Mark ${titleText} as ${completedLabel.label}`}
                      className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold shadow-2xs transition-colors cursor-pointer disabled:cursor-wait focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/40 focus-visible:ring-offset-1"
                    >
                      {isFinishing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      <span>{finishButtonLabel}</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 3. Quick-Select Filter Pills Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div
          role="group"
          aria-label="Quick status filters"
          className="flex items-center gap-1.5 flex-wrap"
        >
          <button
            type="button"
            aria-pressed={selectedStatusLabelId === ''}
            onClick={() => onSelectQuickFilter('')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-900/40 focus-visible:ring-offset-1 ${
              selectedStatusLabelId === ''
                ? 'bg-stone-900 text-white border-stone-900 shadow-2xs'
                : 'bg-white hover:bg-stone-50 text-stone-700 border-stone-200'
            }`}
          >
            <span>All</span>
            <span
              className={`tabular-nums ${
                selectedStatusLabelId === '' ? 'text-stone-300' : 'text-stone-400'
              }`}
            >
              ({totalItems})
            </span>
          </button>

          {orderedPillLabels.map((label) => {
            const count = activeMember.countsByLabelId[label.id] ?? 0;
            const active = isLabelActive(label.id);
            const labelAccent = getAccentStyle(label.color);
            return (
              <button
                key={label.id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectQuickFilter(label.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-900/40 focus-visible:ring-offset-1 ${
                  active
                    ? 'bg-stone-900 text-white border-stone-900 shadow-2xs'
                    : 'bg-white hover:bg-stone-50 text-stone-700 border-stone-200'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    active ? 'bg-amber-300' : labelAccent.dot
                  }`}
                />
                <span>{label.label}</span>
                <span
                  className={`tabular-nums ${active ? 'text-stone-300' : 'text-stone-400'}`}
                >
                  ({count})
                </span>
              </button>
            );
          })}
        </div>

        <p className="text-xs font-medium text-stone-500 shrink-0 tabular-nums">
          {hasActiveFilters
            ? `Showing ${filteredTotal} of ${totalUnfiltered} items`
            : `Showing ${filteredTotal} ${filteredTotal === 1 ? 'item' : 'items'}`}
        </p>
      </div>
    </section>
  );
};

export const StatusProgressDashboardSkeleton: React.FC = () => (
  <section
    aria-label="Loading collection progress dashboard"
    aria-busy="true"
    className="space-y-5 animate-pulse"
  >
    {/* Progress Hero Card Skeleton */}
    <div className="bg-white border border-stone-200/90 rounded-3xl p-5 sm:p-6 shadow-xs space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-stone-200 shrink-0" />
          <div className="space-y-2 min-w-0">
            <div className="h-7 w-52 sm:w-64 bg-stone-200 rounded-xl" />
            <div className="h-3.5 w-40 bg-stone-100 rounded-lg" />
            <div className="flex items-center gap-1.5 pt-1">
              <div className="h-6 w-14 bg-stone-200 rounded-full" />
              <div className="h-6 w-16 bg-stone-100 rounded-full" />
            </div>
          </div>
        </div>

        <div className="grid gap-2 sm:gap-3 grid-cols-3 lg:min-w-[380px]">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="rounded-2xl border border-stone-200/80 bg-stone-50/80 px-2 py-2.5 sm:px-3.5 sm:py-3 space-y-2"
            >
              <div className="h-3 w-14 bg-stone-200 rounded" />
              <div className="h-7 w-10 bg-stone-200 rounded-lg" />
              <div className="h-2.5 w-16 bg-stone-100 rounded" />
            </div>
          ))}
        </div>
      </div>

      {/* Completion Progress Bar Skeleton */}
      <div className="space-y-2 pt-1">
        <div className="flex items-center justify-between gap-2">
          <div className="h-3 w-44 bg-stone-200 rounded" />
          <div className="h-3 w-28 bg-stone-100 rounded" />
        </div>
        <div className="w-full h-2.5 rounded-full bg-stone-100" />
      </div>
    </div>

    {/* Quick Filter Pills Skeleton */}
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="h-8 w-20 bg-stone-200 rounded-full" />
        <div className="h-8 w-24 bg-white border border-stone-200 rounded-full" />
        <div className="h-8 w-28 bg-white border border-stone-200 rounded-full" />
        <div className="h-8 w-24 bg-white border border-stone-200 rounded-full" />
      </div>
      <div className="h-3.5 w-28 bg-stone-100 rounded shrink-0" />
    </div>
  </section>
);

