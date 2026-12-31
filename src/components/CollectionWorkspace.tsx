import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Coins,
  Dices,
  Download,
  Eye,
  EyeOff,
  Filter,
  Layers,
  LayoutGrid,
  List,
  Lock,
  Plus,
  Search,
  Settings2,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, ApiError, downloadAuthenticatedFile } from '../lib/api';
import {
  formatCurrency,
  getAccentStyle,
  getPrimaryTitleField,
  renderCollectionIcon,
} from '../lib/collectionUi';
import { getDefaultSortForCollection } from '../lib/sorting';
import { resolveWorkspaceStatusDisplayState } from '../lib/statusProgress';
import {
  getCachedCollectionDetail,
  getCachedDefaultItems,
  invalidateCachedDefaultItems,
  setCachedCollectionDetail,
  setCachedDefaultItems,
} from '../lib/workspaceCache';
import type {
  CollectionDetail,
  CollectionItem,
  CollectionSummary,
  ItemsResponse,
  MemberStatusEntry,
} from '../types';
import { DynamicItemCard } from './DynamicItemCard';
import { DynamicItemModal } from './DynamicItemModal';
import { RandomPickerModal } from './RandomPickerModal';
import {
  StatusProgressDashboard,
  StatusProgressDashboardSkeleton,
} from './StatusProgressDashboard';

export interface CollectionWorkspaceProps {
  collectionId: string;
  initialSummary?: CollectionSummary | null;
  currentUserId?: string;
  addItemRequestNonce?: number;
  showHeaderManageActions?: boolean;
  onBack: () => void;
  onOpenCustomize?: (collection: CollectionDetail) => void;
  onItemCountChanged?: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
  refreshTrigger: number;
}

function getLocalTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export const CollectionWorkspace: React.FC<CollectionWorkspaceProps> = ({
  collectionId,
  initialSummary = null,
  currentUserId,
  addItemRequestNonce,
  showHeaderManageActions = false,
  onBack,
  onOpenCustomize,
  onItemCountChanged,
  onNotify,
  refreshTrigger,
}) => {
  const [collection, setCollection] = useState<CollectionDetail | null>(() =>
    getCachedCollectionDetail(collectionId)
  );
  const [itemsData, setItemsData] = useState<ItemsResponse | null>(() =>
    getCachedDefaultItems(collectionId)
  );
  const [loadingCol, setLoadingCol] = useState(() => !getCachedCollectionDetail(collectionId));
  const [loadingItems, setLoadingItems] = useState(() => !getCachedDefaultItems(collectionId));
  const [error, setError] = useState<string | null>(null);

  // In-collection search, dynamic filters, sort, view mode
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [fieldFilters, setFieldFilters] = useState<Record<string, string>>({});
  const [statusUserId, setStatusUserId] = useState('');
  const [statusLabelId, setStatusLabelId] = useState('');
  const [activeProgressMemberId, setActiveProgressMemberId] = useState('');
  const [userSortBy, setUserSortBy] = useState<string | null>(null);
  const [userSortDir, setUserSortDir] = useState<'asc' | 'desc' | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [pricesRevealed, setPricesRevealed] = useState(false);

  // Item modal & Random picker modal
  const [modalItem, setModalItem] = useState<CollectionItem | null | undefined>(undefined);
  // undefined = closed, null = create, CollectionItem = view/edit
  const [pickerOpen, setPickerOpen] = useState(false);

  const lastHandledAddNonceRef = useRef(addItemRequestNonce ?? 0);
  const prevCollectionIdRef = useRef(collectionId);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 200);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Reset filters, sort override, drawer, and active member when switching collections without remounting
  useEffect(() => {
    if (prevCollectionIdRef.current === collectionId) return;
    prevCollectionIdRef.current = collectionId;

    const cachedCol = getCachedCollectionDetail(collectionId);
    const cachedItems = getCachedDefaultItems(collectionId);
    setCollection(cachedCol);
    setItemsData(cachedItems);
    setLoadingCol(!cachedCol);
    setLoadingItems(!cachedItems);
    setError(null);
    setPricesRevealed(false);
    setModalItem(undefined);
    setPickerOpen(false);
    setSearchInput('');
    setDebouncedSearch('');
    setFieldFilters({});
    setStatusUserId('');
    setStatusLabelId('');
    setActiveProgressMemberId('');
    setUserSortBy(null);
    setUserSortDir(null);
    setFiltersOpen(false);
  }, [collectionId]);

  useEffect(() => {
    if (addItemRequestNonce === undefined) return;
    if (addItemRequestNonce < lastHandledAddNonceRef.current) {
      lastHandledAddNonceRef.current = addItemRequestNonce;
      return;
    }
    if (
      addItemRequestNonce > lastHandledAddNonceRef.current &&
      collection?.id === collectionId &&
      collection.canEdit
    ) {
      lastHandledAddNonceRef.current = addItemRequestNonce;
      setModalItem(null);
    }
  }, [addItemRequestNonce, collection?.id, collection?.canEdit, collectionId]);

  const collectionReqIdRef = useRef(0);
  const itemsReqIdRef = useRef(0);

  useEffect(() => {
    return () => {
      collectionReqIdRef.current += 1;
      itemsReqIdRef.current += 1;
    };
  }, []);

  const loadCollection = useCallback(async () => {
    const reqId = ++collectionReqIdRef.current;
    setLoadingCol(true);
    setError(null);
    try {
      const res = await apiRequest<{ collection: CollectionDetail }>(
        `/api/collections/${collectionId}`
      );
      if (reqId !== collectionReqIdRef.current) return;
      setCachedCollectionDetail(collectionId, res.collection);
      setCollection(res.collection);
    } catch (err) {
      if (reqId !== collectionReqIdRef.current) return;
      setError(err instanceof ApiError ? err.message : 'Failed to load collection.');
    } finally {
      if (reqId === collectionReqIdRef.current) {
        setLoadingCol(false);
      }
    }
  }, [collectionId]);

  const loadItems = useCallback(async () => {
    const reqId = ++itemsReqIdRef.current;
    setLoadingItems(true);
    const isDefaultUnfilteredQuery =
      !debouncedSearch &&
      !Object.values(fieldFilters).some(Boolean) &&
      !statusUserId &&
      !statusLabelId &&
      userSortBy === null &&
      userSortDir === null;
    try {
      const params = new URLSearchParams();
      if (debouncedSearch) params.set('q', debouncedSearch);
      for (const [k, v] of Object.entries(fieldFilters)) {
        if (v) params.set(`filter_${k}`, v);
      }
      if (statusUserId) params.set('statusUserId', statusUserId);
      if (statusLabelId) params.set('statusLabelId', statusLabelId);
      if (userSortBy !== null) params.set('sortBy', userSortBy);
      if (userSortDir !== null) params.set('sortDir', userSortDir);
      params.set('pageSize', '500');

      const res = await apiRequest<ItemsResponse>(
        `/api/collections/${collectionId}/items?${params.toString()}`
      );
      if (reqId !== itemsReqIdRef.current) return;
      if (isDefaultUnfilteredQuery) {
        setCachedDefaultItems(collectionId, res);
      }
      setItemsData(res);
    } catch (err) {
      if (reqId !== itemsReqIdRef.current) return;
      onNotify(err instanceof ApiError ? err.message : 'Failed to load items.', 'error');
    } finally {
      if (reqId === itemsReqIdRef.current) {
        setLoadingItems(false);
      }
    }
  }, [
    collectionId,
    debouncedSearch,
    fieldFilters,
    statusUserId,
    statusLabelId,
    userSortBy,
    userSortDir,
    onNotify,
  ]);

  useEffect(() => {
    loadCollection();
  }, [loadCollection, refreshTrigger]);

  useEffect(() => {
    loadItems();
  }, [loadItems, refreshTrigger]);

  const statusMembers = itemsData?.statusOverview?.members;

  useEffect(() => {
    if (!statusMembers || statusMembers.length === 0) return;
    setActiveProgressMemberId((prev) => {
      if (prev && statusMembers.some((m) => m.userId === prev)) {
        return prev;
      }
      if (currentUserId && statusMembers.some((m) => m.userId === currentUserId)) {
        return currentUserId;
      }
      return statusMembers[0]?.userId ?? '';
    });
  }, [collectionId, currentUserId, statusMembers]);

  const resolvedActiveMemberId = useMemo(() => {
    if (!statusMembers || statusMembers.length === 0) return '';
    if (activeProgressMemberId && statusMembers.some((m) => m.userId === activeProgressMemberId)) {
      return activeProgressMemberId;
    }
    if (currentUserId && statusMembers.some((m) => m.userId === currentUserId)) {
      return currentUserId;
    }
    return statusMembers[0]?.userId ?? '';
  }, [statusMembers, activeProgressMemberId, currentUserId]);

  const defaultSort = useMemo(
    () =>
      collection && collection.id === collectionId
        ? getDefaultSortForCollection(collection.fields)
        : { sortBy: 'createdAt', sortDir: 'desc' as const },
    [collection, collectionId]
  );
  const effectiveSortBy = userSortBy ?? defaultSort.sortBy;
  const effectiveSortDir = userSortDir ?? defaultSort.sortDir;

  const updateItemStatus = async (
    itemId: string,
    userId: string,
    nextStatusLabelId: string,
    completedAt?: string | null
  ): Promise<boolean> => {
    try {
      const res = await apiRequest<{ memberStatuses: MemberStatusEntry[] }>(
        `/api/collections/${collectionId}/items/${itemId}/status`,
        {
          method: 'PATCH',
          body: { userId, statusLabelId: nextStatusLabelId, completedAt },
        }
      );

      setItemsData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((it) =>
                it.id === itemId ? { ...it, memberStatuses: res.memberStatuses } : it
              ),
            }
          : prev
      );
      setModalItem((prev) =>
        prev && prev.id === itemId ? { ...prev, memberStatuses: res.memberStatuses } : prev
      );
      invalidateCachedDefaultItems(collectionId);
      await loadItems();
      return true;
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : 'Failed to update status.', 'error');
      return false;
    }
  };

  const handleUpdateStatus = async (
    itemId: string,
    userId: string,
    nextStatusLabelId: string,
    completedAt?: string | null
  ) => {
    await updateItemStatus(itemId, userId, nextStatusLabelId, completedAt);
  };

  const handleSelectProgressMember = useCallback(
    (nextUserId: string) => {
      setActiveProgressMemberId(nextUserId);
      if (statusLabelId) {
        setStatusUserId(nextUserId);
      }
    },
    [statusLabelId]
  );

  const handleSelectQuickFilter = useCallback(
    (nextLabelId: string) => {
      if (nextLabelId === '') {
        setStatusLabelId('');
        setStatusUserId('');
      } else {
        setStatusLabelId(nextLabelId);
        setStatusUserId(resolvedActiveMemberId);
      }
    },
    [resolvedActiveMemberId]
  );

  const handleQuickFinish = async (item: CollectionItem, completedLabelId: string) => {
    if (!collection || !resolvedActiveMemberId) return;
    const completedLabel = collection.statusLabels.find((l) => l.id === completedLabelId);
    const completedAt = completedLabel?.tracksCompletionDate ? getLocalTodayDateString() : null;

    const ok = await updateItemStatus(item.id, resolvedActiveMemberId, completedLabelId, completedAt);
    if (ok) {
      const titleField = getPrimaryTitleField(collection.fields);
      const rawTitle =
        titleField && item.data[titleField.fieldKey]
          ? String(item.data[titleField.fieldKey]).trim()
          : '';
      const itemTitle = rawTitle || 'Item';
      onNotify(`Marked "${itemTitle}" as ${completedLabel?.label || 'Finished'}.`);
    }
  };

  const handleExportCsv = async () => {
    if (!collection) return;
    try {
      await downloadAuthenticatedFile(
        `/api/collections/${collection.id}/export-csv`,
        `${collection.name}.csv`
      );
      onNotify('CSV exported.');
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : 'Failed to export CSV.', 'error');
    }
  };

  const clearAllFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setFieldFilters({});
    setStatusUserId('');
    setStatusLabelId('');
  };

  const hasActiveFilters =
    Boolean(debouncedSearch) ||
    Object.values(fieldFilters).some(Boolean) ||
    Boolean(statusUserId) ||
    Boolean(statusLabelId);

  if (loadingCol && !collection) {
    if (initialSummary && initialSummary.id === collectionId) {
      const summaryAccent = getAccentStyle(initialSummary.accentColor);
      return (
        <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5 min-w-0">
              <button
                type="button"
                onClick={onBack}
                className="mt-1 p-2 rounded-xl bg-white border border-stone-200 hover:bg-stone-50 text-stone-600 hover:text-stone-900 transition-colors shrink-0 cursor-pointer"
                title="Back to Collections"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>

              <div
                className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${summaryAccent.iconBg} ${summaryAccent.iconText}`}
              >
                {renderCollectionIcon(initialSummary.icon, 'w-6 h-6')}
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-stone-900 leading-tight truncate">
                    {initialSummary.name}
                  </h1>
                  {initialSummary.familyName ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                      <Users className="w-3 h-3" />
                      {initialSummary.familyName}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-stone-100 text-stone-600 border border-stone-200">
                      <Lock className="w-3 h-3" />
                      Personal
                    </span>
                  )}
                </div>
                {initialSummary.description && (
                  <p className="text-sm text-stone-500 mt-0.5">{initialSummary.description}</p>
                )}
              </div>
            </div>
          </div>

          {initialSummary.statusTrackingEnabled ? (
            <StatusProgressDashboardSkeleton />
          ) : (
            <div className="flex flex-wrap items-center gap-3 animate-pulse">
              <div className="h-12 w-32 bg-white border border-stone-200/80 rounded-2xl" />
            </div>
          )}

          <div className="h-14 w-full bg-white border border-stone-200/90 rounded-2xl animate-pulse" />

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 lg:gap-5 animate-pulse">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-64 bg-white border border-stone-200 rounded-2xl" />
            ))}
          </div>
        </main>
      );
    }

    return (
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-6 animate-pulse">
        <div className="h-8 w-48 bg-stone-200 rounded-xl" />
        <div className="h-24 w-full bg-white border border-stone-200 rounded-2xl" />
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 lg:gap-5">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-64 bg-white border border-stone-200 rounded-2xl" />
          ))}
        </div>
      </main>
    );
  }

  if (error || !collection) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <p className="text-sm font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-2xl p-4">
          {error || 'Collection could not be loaded.'}
        </p>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 text-white text-sm font-semibold cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Collections
        </button>
      </main>
    );
  }

  const accent = getAccentStyle(collection.accentColor);
  const filterableFields = collection.fields.filter((f) => f.isFilterable);
  const sortableFields = collection.fields.filter(
    (f) => f.fieldType !== 'image' && f.fieldType !== 'textarea'
  );
  const items = itemsData?.items ?? [];
  const totalCollectionItems = itemsData?.totalUnfiltered ?? collection.itemCount;

  const { statusDashboardMode, showStandardSummaryPills } = resolveWorkspaceStatusDisplayState({
    collection,
    collectionId,
    itemsData,
    loadingItems,
  });
  const currencyFields = itemsData?.summary.currencyFields ?? [];

  const hasStatusFilterControls =
    collection.statusTrackingEnabled &&
    collection.statusLabels.length > 0 &&
    collection.trackedMembers.length > 0;
  const hasFilterControls = filterableFields.length > 0 || hasStatusFilterControls;
  const populatedFilterableFields = filterableFields
    .map((field) => {
      const options =
        field.fieldType === 'boolean'
          ? ['true', 'false']
          : itemsData?.facets?.[field.fieldKey]?.length
            ? itemsData.facets[field.fieldKey]
            : field.options;
      return { field, options };
    })
    .filter(({ options }) => Boolean(options && options.length > 0));
  const activeNonSearchFilterCount =
    Object.values(fieldFilters).filter(Boolean).length +
    (statusUserId ? 1 : 0) +
    (statusLabelId ? 1 : 0);

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="mt-1 p-2 rounded-xl bg-white border border-stone-200 hover:bg-stone-50 text-stone-600 hover:text-stone-900 transition-colors shrink-0 cursor-pointer"
            title="Back to Collections"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${accent.iconBg} ${accent.iconText}`}
          >
            {renderCollectionIcon(collection.icon, 'w-6 h-6')}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-stone-900 leading-tight truncate">
                {collection.name}
              </h1>
              {collection.familyName ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                  <Users className="w-3 h-3" />
                  {collection.familyName}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-stone-100 text-stone-600 border border-stone-200">
                  <Lock className="w-3 h-3" />
                  Personal
                </span>
              )}
            </div>
            {collection.description && (
              <p className="text-sm text-stone-500 mt-0.5">{collection.description}</p>
            )}
          </div>
        </div>

        {/* Management actions (shown only in Local Guest Mode; registered users manage in Settings) */}
        {collection.canEdit && showHeaderManageActions && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-stone-200 hover:border-stone-300 text-stone-700 text-xs font-semibold transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            {onOpenCustomize && (
              <button
                type="button"
                onClick={() => onOpenCustomize(collection)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-stone-200 hover:border-stone-300 text-stone-700 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5" />
                Customize Structure
              </button>
            )}
          </div>
        )}
      </div>

      {/* Automatic Summary Stats Bar */}
      {showStandardSummaryPills ? (() => {
        const primaryCurrencyFieldMeta =
          collection.fields.find((f) => f.fieldType === 'currency') ?? null;
        const primaryCurrency = currencyFields[0] ?? null;
        const hasCurrencySummary = Boolean(primaryCurrency || primaryCurrencyFieldMeta);
        const primaryCurrencyLabel =
          primaryCurrency?.label ?? primaryCurrencyFieldMeta?.label ?? 'Price';
        const extraCurrencyFields = currencyFields.slice(1);
        const displayedItemCount = itemsData?.summary.totalItems ?? collection.itemCount;
        const itemCountUnit =
          hasActiveFilters && itemsData
            ? `of ${itemsData.totalUnfiltered} items`
            : displayedItemCount === 1
              ? 'item'
              : 'items';

        return (
          <section
            aria-label="Collection summary"
            className="bg-white border border-stone-200/90 rounded-3xl p-3.5 sm:p-5 shadow-xs space-y-3 sm:space-y-4"
          >
            <div
              className={
                hasCurrencySummary
                  ? 'grid grid-cols-3 gap-2.5 sm:gap-6 divide-x divide-stone-100'
                  : 'flex flex-wrap items-center justify-between gap-4'
              }
            >
              {/* Collection Size */}
              <div className="min-w-0 space-y-1 sm:space-y-1.5">
                <Layers className="w-4 h-4 text-amber-600 shrink-0" />
                <div className="text-[9px] sm:text-[11px] font-bold uppercase tracking-wider text-amber-700 leading-tight truncate">
                  Collection Size
                </div>
                <div className="flex items-baseline gap-1 sm:gap-2 min-w-0">
                  <span className="text-base sm:text-2xl lg:text-3xl font-bold text-stone-900 tabular-nums leading-none">
                    {displayedItemCount}
                  </span>
                  <span className="text-[11px] sm:text-sm font-medium text-stone-500 truncate">
                    {itemCountUnit}
                  </span>
                </div>
              </div>

              {/* Total Price (click *** to reveal/hide) */}
              {hasCurrencySummary && (
                <div className="min-w-0 pl-2.5 sm:pl-6 space-y-1 sm:space-y-1.5">
                  <Coins className="w-4 h-4 text-amber-600 shrink-0" />
                  <div className="text-[9px] sm:text-[11px] font-bold uppercase tracking-wider text-amber-700 leading-tight truncate">
                    Total {primaryCurrencyLabel}
                  </div>
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => setPricesRevealed((prev) => !prev)}
                      aria-pressed={pricesRevealed}
                      aria-label={
                        pricesRevealed
                          ? `Hide ${primaryCurrencyLabel} values`
                          : `Reveal ${primaryCurrencyLabel} values`
                      }
                      title={
                        pricesRevealed
                          ? 'Click to hide prices'
                          : 'Click to reveal prices and show prices on covers'
                      }
                      className="group inline-flex items-center gap-1 sm:gap-2 max-w-full rounded-xl -mx-1 px-1 py-0.5 hover:bg-stone-50 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/40"
                    >
                      <span className="text-base sm:text-2xl lg:text-3xl font-bold text-stone-900 tabular-nums leading-none truncate">
                        {pricesRevealed
                          ? primaryCurrency
                            ? formatCurrency(primaryCurrency.total)
                            : '—'
                          : '***'}
                      </span>
                      {pricesRevealed ? (
                        <EyeOff className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-stone-400 group-hover:text-stone-600 transition-colors shrink-0" />
                      ) : (
                        <Eye className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-stone-400 group-hover:text-amber-700 transition-colors shrink-0" />
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* Average Price (click *** to reveal/hide) */}
              {hasCurrencySummary && (
                <div className="min-w-0 pl-2.5 sm:pl-6 space-y-1 sm:space-y-1.5">
                  <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
                  <div className="text-[9px] sm:text-[11px] font-bold uppercase tracking-wider text-amber-700 leading-tight truncate">
                    Avg {primaryCurrencyLabel}
                  </div>
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => setPricesRevealed((prev) => !prev)}
                      aria-pressed={pricesRevealed}
                      aria-label={
                        pricesRevealed
                          ? `Hide average ${primaryCurrencyLabel}`
                          : `Reveal average ${primaryCurrencyLabel}`
                      }
                      title={
                        pricesRevealed
                          ? 'Click to hide prices'
                          : 'Click to reveal prices and show prices on covers'
                      }
                      className="group inline-flex items-center gap-1 sm:gap-2 max-w-full rounded-xl -mx-1 px-1 py-0.5 hover:bg-stone-50 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/40"
                    >
                      <span className="text-base sm:text-2xl lg:text-3xl font-bold text-stone-900 tabular-nums leading-none truncate">
                        {pricesRevealed
                          ? primaryCurrency
                            ? formatCurrency(primaryCurrency.average)
                            : '—'
                          : '***'}
                      </span>
                      {pricesRevealed ? (
                        <EyeOff className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-stone-400 group-hover:text-stone-600 transition-colors shrink-0" />
                      ) : (
                        <Eye className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-stone-400 group-hover:text-amber-700 transition-colors shrink-0" />
                      )}
                    </button>
                  </div>
                </div>
              )}

              {!hasCurrencySummary &&
                collection.statusTrackingEnabled &&
                collection.trackedMembers.length > 0 && (
                  <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-stone-50 border border-stone-200/80 text-xs text-stone-600">
                    <Users className="w-3.5 h-3.5 text-amber-700" />
                    <span className="font-semibold text-stone-800">
                      {collection.statusTrackerName}:
                    </span>
                    <span>{collection.trackedMembers.map((m) => m.displayName).join(', ')}</span>
                  </div>
                )}
            </div>

            {extraCurrencyFields.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-stone-100">
                {extraCurrencyFields.map((cf) => (
                  <button
                    key={cf.fieldKey}
                    type="button"
                    onClick={() => setPricesRevealed((prev) => !prev)}
                    className="inline-flex items-baseline gap-2 px-3 py-1.5 rounded-xl bg-stone-50 hover:bg-stone-100 border border-stone-200/80 text-xs transition-colors cursor-pointer"
                  >
                    <span className="font-semibold uppercase tracking-wider text-stone-500">
                      Total {cf.label}
                    </span>
                    <span className="font-bold text-stone-900 tabular-nums">
                      {pricesRevealed ? formatCurrency(cf.total) : '***'}
                    </span>
                    {cf.count > 0 && (
                      <span className="text-stone-500 tabular-nums">
                        (avg {pricesRevealed ? formatCurrency(cf.average) : '***'})
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </section>
        );
      })() : currencyFields.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3">
          {currencyFields.map((cf) => (
            <div
              key={cf.fieldKey}
              className="bg-white border border-stone-200/80 rounded-2xl px-4 py-2.5 flex items-baseline gap-2.5"
            >
              <span className="text-xs font-semibold uppercase tracking-wider text-stone-400">
                Total {cf.label}
              </span>
              <span className="text-lg font-bold text-emerald-800">
                {formatCurrency(cf.total)}
              </span>
              {cf.count > 0 && (
                <span className="text-xs text-stone-400">
                  (avg {formatCurrency(cf.average)})
                </span>
              )}
            </div>
          ))}
        </div>
      ) : null}

      {/* Status Progress Dashboard (status-tracked collections, non-guest) */}
      {statusDashboardMode === 'ready' && itemsData?.statusOverview ? (
        <StatusProgressDashboard
          collection={collection}
          statusOverview={itemsData.statusOverview}
          activeMemberId={resolvedActiveMemberId}
          selectedStatusLabelId={statusLabelId}
          selectedStatusUserId={statusUserId}
          filteredTotal={itemsData.total}
          totalUnfiltered={itemsData.totalUnfiltered}
          hasActiveFilters={hasActiveFilters}
          onSelectMember={handleSelectProgressMember}
          onSelectQuickFilter={handleSelectQuickFilter}
          onOpenItem={(item) => setModalItem(item)}
          onQuickFinish={handleQuickFinish}
        />
      ) : statusDashboardMode === 'loading' ? (
        <StatusProgressDashboardSkeleton />
      ) : null}

      {/* Compact Single-Row Toolbar & Collapsible Filter Drawer */}
      <div className="bg-white border border-stone-200/90 rounded-2xl p-3 sm:p-3.5 space-y-3 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
          {/* In-collection search */}
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={`Search inside ${collection.name}...`}
              className="w-full pl-10 pr-9 py-2 bg-stone-50 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:bg-white"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Sort, Filters Toggle, View Toggle & Item Count */}
          <div className="flex flex-nowrap items-center gap-1.5 sm:gap-2 min-w-0 lg:shrink-0">
            <div className="flex-1 min-w-0 lg:flex-initial inline-flex items-center bg-stone-50 border border-stone-200 rounded-xl px-2 sm:px-2.5 py-1.5 gap-1 sm:gap-1.5">
              <ArrowUpDown className="w-3.5 h-3.5 text-stone-400 shrink-0" />
              <select
                aria-label="Sort items by"
                value={effectiveSortBy}
                onChange={(e) => {
                  const nextSortBy = e.target.value;
                  setUserSortBy(nextSortBy);
                  setUserSortDir(
                    nextSortBy === 'createdAt' || nextSortBy === 'updatedAt' ? 'desc' : 'asc'
                  );
                }}
                className="min-w-0 flex-1 max-w-full truncate bg-transparent text-xs font-semibold text-stone-700 focus:outline-none cursor-pointer"
              >
                <option value="createdAt">Date Added</option>
                <option value="updatedAt">Recently Updated</option>
                {sortableFields.map((f) => (
                  <option key={f.fieldKey} value={f.fieldKey}>
                    {f.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  setUserSortBy(effectiveSortBy);
                  setUserSortDir(effectiveSortDir === 'asc' ? 'desc' : 'asc');
                }}
                className="px-1.5 py-0.5 rounded-md bg-white border border-stone-200 text-[11px] font-bold text-stone-600 hover:text-stone-900 shrink-0 cursor-pointer"
                title="Toggle sort direction"
                aria-label={`Sort direction: ${effectiveSortDir === 'asc' ? 'ascending' : 'descending'}`}
              >
                {effectiveSortDir === 'asc' ? 'ASC' : 'DESC'}
              </button>
            </div>

            {hasFilterControls && (
              <button
                type="button"
                aria-expanded={filtersOpen}
                onClick={() => setFiltersOpen((o) => !o)}
                className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-900/30 ${
                  filtersOpen || activeNonSearchFilterCount > 0
                    ? 'bg-stone-900 text-white border-stone-900 shadow-2xs'
                    : 'bg-stone-50 hover:bg-stone-100 text-stone-700 border-stone-200'
                }`}
              >
                <Filter className="w-3.5 h-3.5 shrink-0" />
                <span>Filters</span>
                {activeNonSearchFilterCount > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-amber-300 text-stone-950 text-[10px] font-bold tabular-nums leading-none">
                    {activeNonSearchFilterCount}
                  </span>
                )}
              </button>
            )}

            {totalCollectionItems > 0 && (
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                className="inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 rounded-xl border bg-amber-50/80 hover:bg-amber-100/80 text-amber-900 border-amber-200/90 text-xs font-semibold transition-colors shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/30"
                title="Pick a random item"
                aria-label="Random picker"
              >
                <Dices className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Random</span>
              </button>
            )}

            <div className="inline-flex bg-stone-100 p-0.5 sm:p-1 rounded-xl border border-stone-200/80 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`p-1 sm:p-1.5 rounded-lg cursor-pointer transition-colors ${
                  viewMode === 'grid'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-500 hover:text-stone-800'
                }`}
                aria-label="Grid view"
              >
                <LayoutGrid className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`p-1 sm:p-1.5 rounded-lg cursor-pointer transition-colors ${
                  viewMode === 'list'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-500 hover:text-stone-800'
                }`}
                aria-label="List view"
              >
                <List className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>
            </div>

            <div
              className="px-2 sm:px-2.5 py-1.5 rounded-xl bg-stone-50 border border-stone-200 text-xs font-semibold text-stone-600 tabular-nums shrink-0"
              title={
                hasActiveFilters && itemsData
                  ? `Showing ${itemsData.total} of ${itemsData.totalUnfiltered} items`
                  : `${itemsData?.total ?? collection.itemCount} items`
              }
            >
              {hasActiveFilters && itemsData
                ? `${itemsData.total} / ${itemsData.totalUnfiltered}`
                : `${itemsData?.total ?? collection.itemCount}`}
            </div>
          </div>
        </div>

        {/* Collapsible Filter Drawer */}
        {hasFilterControls && filtersOpen && (
          <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-stone-100">
            {populatedFilterableFields.map(({ field, options }) => {
              const currentVal = fieldFilters[field.fieldKey] || '';
              return (
                <select
                  key={field.fieldKey}
                  value={currentVal}
                  onChange={(e) =>
                    setFieldFilters((prev) => ({
                      ...prev,
                      [field.fieldKey]: e.target.value,
                    }))
                  }
                  className={`px-2.5 py-1.5 rounded-xl border text-xs font-medium cursor-pointer focus:outline-none ${
                    currentVal
                      ? 'bg-stone-900 text-white border-stone-900'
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
                  value={statusUserId}
                  onChange={(e) => {
                    const nextUserId = e.target.value;
                    setStatusUserId(nextUserId);
                    if (nextUserId) {
                      setActiveProgressMemberId(nextUserId);
                    }
                  }}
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

            {populatedFilterableFields.length === 0 && !hasStatusFilterControls && (
              <span className="text-xs text-stone-400">No filter options available yet.</span>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
              >
                <X className="w-3 h-3" />
                Reset
              </button>
            )}
          </div>
        )}
      </div>

      {/* Items Grid / List */}
      {loadingItems && !itemsData ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 lg:gap-5">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-64 rounded-2xl bg-white border border-stone-200 animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white border border-dashed border-stone-300 rounded-3xl p-10 text-center space-y-3">
          <p className="font-editorial text-2xl font-semibold text-stone-900">
            {hasActiveFilters ? 'No items match your filters' : 'This collection is empty'}
          </p>
          <p className="text-xs text-stone-500">
            {hasActiveFilters
              ? 'Try clearing or adjusting your search query and active filters.'
              : collection.canEdit
                ? 'Click "Add Item" to record your first entry.'
                : 'There are currently no items in this collection.'}
          </p>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={clearAllFilters}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-semibold cursor-pointer"
            >
              Clear Filters
            </button>
          ) : (
            collection.canEdit && (
              <button
                type="button"
                onClick={() => setModalItem(null)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add First Item
              </button>
            )
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 lg:gap-5">
          {items.map((item) => (
            <DynamicItemCard
              key={item.id}
              collection={collection}
              item={item}
              viewMode="grid"
              managePriceDisplay={showStandardSummaryPills}
              showPriceOnCover={pricesRevealed}
              onOpen={() => setModalItem(item)}
              onUpdateStatus={handleUpdateStatus}
            />
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <DynamicItemCard
              key={item.id}
              collection={collection}
              item={item}
              viewMode="list"
              managePriceDisplay={showStandardSummaryPills}
              showPriceOnCover={pricesRevealed}
              onOpen={() => setModalItem(item)}
              onUpdateStatus={handleUpdateStatus}
            />
          ))}
        </div>
      )}

      {/* Item Detail / Create / Edit Modal */}
      {modalItem !== undefined && (
        <DynamicItemModal
          collection={collection}
          item={modalItem}
          fieldSuggestions={itemsData?.facets}
          onClose={() => setModalItem(undefined)}
          onSaved={(savedItem, isNew) => {
            if (isNew) {
              setModalItem(undefined);
              onNotify('Item added.');
              onItemCountChanged?.();
            } else {
              setModalItem(savedItem);
              onNotify('Item updated.');
            }
            invalidateCachedDefaultItems(collectionId);
            loadItems();
          }}
          onDeleted={() => {
            setModalItem(undefined);
            onNotify('Item deleted.');
            onItemCountChanged?.();
            invalidateCachedDefaultItems(collectionId);
            loadItems();
          }}
          onUpdateStatus={handleUpdateStatus}
        />
      )}

      {/* Random Choice Wheel & Slot-Machine Picker Modal */}
      {pickerOpen && (
        <RandomPickerModal
          collection={collection}
          initialItems={items}
          initialFacets={itemsData?.facets ?? {}}
          initialFilters={{
            q: debouncedSearch,
            fieldFilters,
            statusUserId,
            statusLabelId,
          }}
          onClose={() => setPickerOpen(false)}
          onOpenItem={(item) => {
            setPickerOpen(false);
            setModalItem(item);
          }}
        />
      )}
    </main>
  );
};
