import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Eye,
  EyeOff,
  GripVertical,
  Layers,
  Loader2,
  RefreshCw,
  Users,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import { getAccentStyle, renderCollectionIcon } from '../lib/collectionUi';
import { reorderList, sortCollectionsForTabs } from '../lib/statusProgress';
import type { CollectionSummary, TabPreferenceInput } from '../types';

export interface TabPreferencesPanelProps {
  collections: CollectionSummary[];
  onOptimisticChange?: (tabs: TabPreferenceInput[]) => void;
  onSaved: () => Promise<void> | void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

interface DraftTabRow {
  collection: CollectionSummary;
  showInTabs: boolean;
}

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

const TAB_DRAG_MIME = 'application/x-hc-tab-index';

function buildInitialDraft(collections: readonly CollectionSummary[]): DraftTabRow[] {
  return sortCollectionsForTabs(collections).map((collection) => ({
    collection,
    showInTabs: collection.showInTabs !== false,
  }));
}

function buildPreferencesPayload(rows: readonly DraftTabRow[]): TabPreferenceInput[] {
  return rows.map((row, idx) => ({
    collectionId: row.collection.id,
    showInTabs: row.showInTabs,
    sortOrder: idx,
  }));
}

export const TabPreferencesPanel: React.FC<TabPreferencesPanelProps> = ({
  collections,
  onOptimisticChange,
  onSaved,
  onNotify,
}) => {
  const [draft, setDraft] = useState<DraftTabRow[]>(() => buildInitialDraft(collections));
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const ulRef = useRef<HTMLUListElement | null>(null);
  const draggedIndexRef = useRef<number | null>(null);
  const touchDragStartRef = useRef<number | null>(null);
  const touchDragOverRef = useRef<number | null>(null);

  // Refs for serialized instant auto-save queue
  const draftRef = useRef<DraftTabRow[]>(draft);
  const isMountedRef = useRef(true);
  const isSavingRef = useRef(false);
  const latestQueuedPayloadRef = useRef<TabPreferenceInput[] | null>(null);
  const saveVersionRef = useRef(0);
  const lastFailedPayloadRef = useRef<TabPreferenceInput[] | null>(null);
  const onOptimisticChangeRef = useRef(onOptimisticChange);
  const onSavedRef = useRef(onSaved);
  const onNotifyRef = useRef(onNotify);

  useEffect(() => {
    onOptimisticChangeRef.current = onOptimisticChange;
  }, [onOptimisticChange]);

  useEffect(() => {
    onSavedRef.current = onSaved;
  }, [onSaved]);

  useEffect(() => {
    onNotifyRef.current = onNotify;
  }, [onNotify]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const hasPendingOrFailedSave =
      isSavingRef.current ||
      latestQueuedPayloadRef.current !== null ||
      lastFailedPayloadRef.current !== null;

    if (!hasPendingOrFailedSave) {
      const next = buildInitialDraft(collections);
      draftRef.current = next;
      setDraft(next);
      return;
    }

    // Preserve local draft order & visibility while a save is in-flight, queued, or failed.
    // Refresh collection metadata, drop removed collections, and append newly added ones.
    const byId = new Map(collections.map((col) => [col.id, col]));
    const next: DraftTabRow[] = [];
    const seen = new Set<string>();

    for (const row of draftRef.current) {
      const latest = byId.get(row.collection.id);
      if (latest) {
        next.push({ collection: latest, showInTabs: row.showInTabs });
        seen.add(latest.id);
      }
    }

    const newlyAdded = sortCollectionsForTabs(
      collections.filter((col) => !seen.has(col.id))
    );
    for (const col of newlyAdded) {
      next.push({
        collection: col,
        showInTabs: col.showInTabs !== false,
      });
    }

    draftRef.current = next;
    setDraft(next);
  }, [collections]);

  const flushSaveQueue = useCallback(async () => {
    if (isSavingRef.current) return;
    isSavingRef.current = true;

    try {
      while (latestQueuedPayloadRef.current !== null) {
        const payloadToSave = latestQueuedPayloadRef.current;
        latestQueuedPayloadRef.current = null;
        const versionAtDispatch = saveVersionRef.current;

        if (isMountedRef.current) {
          setSaveStatus('saving');
          setError(null);
        }

        try {
          await apiRequest<{ tabs: TabPreferenceInput[] }>('/api/preferences/tabs', {
            method: 'PUT',
            body: { tabs: payloadToSave },
          });

          if (
            latestQueuedPayloadRef.current !== null ||
            saveVersionRef.current !== versionAtDispatch
          ) {
            continue;
          }

          lastFailedPayloadRef.current = null;

          try {
            await onSavedRef.current();
          } catch {
            // Keep optimistic order intact if background reconciliation fails
          }

          if (
            latestQueuedPayloadRef.current !== null ||
            saveVersionRef.current !== versionAtDispatch
          ) {
            onOptimisticChangeRef.current?.(buildPreferencesPayload(draftRef.current));
            continue;
          }

          if (isMountedRef.current) {
            setSaveStatus('saved');
            setError(null);
          }
        } catch (err) {
          const message =
            err instanceof ApiError
              ? err.message
              : 'Failed to save navigation tab settings.';
          lastFailedPayloadRef.current = payloadToSave;

          if (latestQueuedPayloadRef.current !== null) {
            continue;
          }

          if (isMountedRef.current) {
            setSaveStatus('error');
            setError(message);
          }
          onNotifyRef.current(message, 'error');
        }
      }
    } finally {
      isSavingRef.current = false;
      if (latestQueuedPayloadRef.current !== null) {
        void flushSaveQueue();
      }
    }
  }, []);

  const commitDraft = useCallback(
    (nextDraft: DraftTabRow[]) => {
      draftRef.current = nextDraft;
      setDraft(nextDraft);
      setSaveStatus('saving');
      setError(null);

      const payload = buildPreferencesPayload(nextDraft);
      onOptimisticChangeRef.current?.(payload);

      saveVersionRef.current += 1;
      latestQueuedPayloadRef.current = payload;
      lastFailedPayloadRef.current = null;
      void flushSaveQueue();
    },
    [flushSaveQueue]
  );

  const commitReorder = useCallback(
    (fromIndex: number, toIndex: number) => {
      const current = draftRef.current;
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= current.length ||
        toIndex >= current.length
      ) {
        return;
      }
      commitDraft(reorderList(current, fromIndex, toIndex));
    },
    [commitDraft]
  );

  const handleToggleVisibility = (collectionId: string) => {
    const nextDraft = draftRef.current.map((row) =>
      row.collection.id === collectionId
        ? { ...row, showInTabs: !row.showInTabs }
        : row
    );
    commitDraft(nextDraft);
  };

  const handleSetAllVisibility = (showInTabs: boolean) => {
    const current = draftRef.current;
    const hasChange = current.some((row) => row.showInTabs !== showInTabs);
    if (!hasChange) return;
    commitDraft(current.map((row) => ({ ...row, showInTabs })));
  };

  const handleRetrySave = () => {
    const payload = buildPreferencesPayload(draftRef.current);
    setSaveStatus('saving');
    setError(null);
    onOptimisticChangeRef.current?.(payload);
    saveVersionRef.current += 1;
    latestQueuedPayloadRef.current = payload;
    lastFailedPayloadRef.current = null;
    void flushSaveQueue();
  };

  // Desktop HTML5 drag-and-drop handlers
  const handleRowDragStart = (e: React.DragEvent<HTMLLIElement>, idx: number) => {
    if (draftRef.current.length <= 1) {
      e.preventDefault();
      return;
    }
    if (
      e.target instanceof Element &&
      e.target.closest('button, select, option, input')
    ) {
      e.preventDefault();
      return;
    }
    draggedIndexRef.current = idx;
    setDraggedIndex(idx);
    setDragOverIndex(idx);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(TAB_DRAG_MIME, String(idx));
  };

  const handleRowDragOver = (e: React.DragEvent<HTMLLIElement>, idx: number) => {
    const isInternalTabDrag =
      draggedIndexRef.current !== null ||
      Array.from(e.dataTransfer.types).includes(TAB_DRAG_MIME);
    if (!isInternalTabDrag) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverIndex !== idx) {
      setDragOverIndex(idx);
    }
  };

  const handleRowDrop = (e: React.DragEvent<HTMLLIElement>, idx: number) => {
    let fromIdx = draggedIndexRef.current;
    if (fromIdx === null) {
      const raw = e.dataTransfer.getData(TAB_DRAG_MIME).trim();
      if (/^\d+$/.test(raw)) {
        fromIdx = Number(raw);
      }
    }
    draggedIndexRef.current = null;
    setDraggedIndex(null);
    setDragOverIndex(null);
    if (fromIdx === null) {
      return;
    }
    e.preventDefault();
    if (fromIdx !== idx) {
      commitReorder(fromIdx, idx);
    }
  };

  const handleRowDragEnd = () => {
    draggedIndexRef.current = null;
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  // Mobile touch / pen pointer drag handlers (on drag handle only)
  const releasePointerSafely = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  const handleGripPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    idx: number
  ) => {
    if (
      draftRef.current.length <= 1 ||
      (e.pointerType !== 'touch' && e.pointerType !== 'pen')
    ) {
      return;
    }
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    touchDragStartRef.current = idx;
    touchDragOverRef.current = idx;
    setDraggedIndex(idx);
    setDragOverIndex(idx);
  };

  const handleGripPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (touchDragStartRef.current === null || !ulRef.current) return;
    e.preventDefault();

    const rows = Array.from(
      ulRef.current.querySelectorAll<HTMLElement>('[data-tab-row-index]')
    );
    if (rows.length === 0) return;

    let targetIdx = touchDragOverRef.current ?? touchDragStartRef.current;
    const firstRect = rows[0].getBoundingClientRect();
    const lastRect = rows[rows.length - 1].getBoundingClientRect();

    if (e.clientY <= firstRect.top) {
      targetIdx = 0;
    } else if (e.clientY >= lastRect.bottom) {
      targetIdx = rows.length - 1;
    } else {
      for (const rowEl of rows) {
        const rect = rowEl.getBoundingClientRect();
        const rowIdx = Number(rowEl.dataset.tabRowIndex);
        if (
          Number.isInteger(rowIdx) &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom
        ) {
          targetIdx = rowIdx;
          break;
        }
      }
    }

    const clamped = Math.max(0, Math.min(draftRef.current.length - 1, targetIdx));
    if (touchDragOverRef.current !== clamped) {
      touchDragOverRef.current = clamped;
      setDragOverIndex(clamped);
    }
  };

  const handleGripPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (touchDragStartRef.current === null) return;
    releasePointerSafely(e);

    const fromIdx = touchDragStartRef.current;
    const toIdx = touchDragOverRef.current ?? fromIdx;
    touchDragStartRef.current = null;
    touchDragOverRef.current = null;
    setDraggedIndex(null);
    setDragOverIndex(null);

    if (fromIdx !== toIdx) {
      commitReorder(fromIdx, toIdx);
    }
  };

  const handleGripPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (touchDragStartRef.current === null) return;
    releasePointerSafely(e);
    touchDragStartRef.current = null;
    touchDragOverRef.current = null;
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  if (draft.length === 0) {
    return (
      <div className="py-10 px-4 text-center space-y-3">
        <div className="w-11 h-11 rounded-2xl bg-stone-100 text-stone-500 flex items-center justify-center mx-auto">
          <Layers className="w-5 h-5" />
        </div>
        <div className="space-y-1 max-w-sm mx-auto">
          <p className="text-sm font-semibold text-stone-900">
            No collections available yet
          </p>
          <p className="text-xs text-stone-500 leading-relaxed">
            Collections you create or share with a family will appear here so you can pin and order them in your quick-switch navigation bar.
          </p>
        </div>
      </div>
    );
  }

  const visibleRows = draft.filter((row) => row.showInTabs);
  const visibleCount = visibleRows.length;

  return (
    <div className="space-y-4">
      {/* Top Bar: Counter & Quick Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-stone-100">
        <div>
          <p className="text-xs font-semibold text-stone-800">
            {visibleCount} of {draft.length}{' '}
            {draft.length === 1 ? 'collection' : 'collections'} shown in tabs
          </p>
          <p className="text-[11px] text-stone-500 mt-0.5">
            Drag handles, pick a position number, or use arrow buttons to reorder immediately.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={visibleCount === draft.length}
            onClick={() => handleSetAllVisibility(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 disabled:opacity-45 text-stone-700 text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <Eye className="w-3.5 h-3.5 text-stone-500" />
            Show All
          </button>
          <button
            type="button"
            disabled={visibleCount === 0}
            onClick={() => handleSetAllVisibility(false)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 disabled:opacity-45 text-stone-700 text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <EyeOff className="w-3.5 h-3.5 text-stone-500" />
            Hide All
          </button>
        </div>
      </div>

      {/* Live Tab Bar Preview */}
      <div className="p-3.5 rounded-2xl bg-[#FAF9F6] border border-stone-200/80 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
            Tab Bar Preview
          </span>
          <span className="text-[11px] text-stone-400">Left-to-right order</span>
        </div>

        {visibleRows.length === 0 ? (
          <p className="text-xs text-stone-500 py-1">
            All collections are hidden from quick-switch tabs. Toggle any collection below to pin it.
          </p>
        ) : (
          <div
            aria-label="Tab bar order preview"
            className="flex flex-wrap items-center gap-1.5"
          >
            {visibleRows.map(({ collection: col }, visIdx) => (
              <div
                key={col.id}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white border border-stone-200/90 shadow-2xs text-xs font-semibold text-stone-800 max-w-full"
              >
                <span className="bg-stone-900 text-amber-300 text-[10px] font-bold w-4 h-4 rounded-full inline-flex items-center justify-center shrink-0">
                  {visIdx + 1}
                </span>
                <span className="text-stone-500 shrink-0">
                  {renderCollectionIcon(col.icon, 'w-3.5 h-3.5 shrink-0')}
                </span>
                <span className="max-w-[140px] truncate">{col.name}</span>
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none bg-stone-100 text-stone-600 shrink-0">
                  {col.itemCount}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Inline Error Banner with Retry */}
      {error && (
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={handleRetrySave}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-rose-300 hover:bg-rose-100/70 text-rose-800 text-xs font-semibold transition-colors cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry Save
          </button>
        </div>
      )}

      {/* Reorderable Collection Rows */}
      <ul
        ref={ulRef}
        className="space-y-2"
        aria-label="Collection navigation tabs order"
      >
        {draft.map((row, idx) => {
          const { collection: col, showInTabs } = row;
          const accent = getAccentStyle(col.accentColor);
          const isFirst = idx === 0;
          const isLast = idx === draft.length - 1;
          const isDragged = draggedIndex === idx;
          const isDropTarget =
            dragOverIndex === idx && draggedIndex !== null && draggedIndex !== idx;

          const rowSurfaceClass = isDropTarget
            ? 'ring-2 ring-amber-400 border-amber-400 bg-amber-50/40'
            : isDragged
              ? 'opacity-60 border-stone-400 bg-stone-50'
              : showInTabs
                ? 'bg-white border-stone-200/90'
                : 'bg-stone-50/70 border-stone-200/60';

          return (
            <li
              key={col.id}
              data-tab-row-index={idx}
              draggable={draft.length > 1}
              onDragStart={(e) => handleRowDragStart(e, idx)}
              onDragOver={(e) => handleRowDragOver(e, idx)}
              onDrop={(e) => handleRowDrop(e, idx)}
              onDragEnd={handleRowDragEnd}
              className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 sm:gap-3 p-3 sm:p-3.5 rounded-2xl border transition-all ${rowSurfaceClass}`}
            >
              {/* Left: Drag Handle, Position Picker, Icon, Name & Meta */}
              <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
                <div
                  aria-label={`Drag to reorder ${col.name}`}
                  title={draft.length > 1 ? 'Drag to reorder' : undefined}
                  onPointerDown={(e) => handleGripPointerDown(e, idx)}
                  onPointerMove={handleGripPointerMove}
                  onPointerUp={handleGripPointerUp}
                  onPointerCancel={handleGripPointerCancel}
                  className={`p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 touch-none select-none shrink-0 transition-colors ${
                    draft.length > 1
                      ? 'cursor-grab active:cursor-grabbing'
                      : 'opacity-30 cursor-default'
                  }`}
                >
                  <GripVertical className="w-4 h-4" aria-hidden="true" />
                </div>

                <select
                  aria-label={`Position for ${col.name}`}
                  value={idx}
                  disabled={draft.length <= 1}
                  onChange={(e) => commitReorder(idx, Number(e.target.value))}
                  className="px-2 py-1.5 rounded-xl border border-stone-300 bg-stone-50 hover:bg-white text-xs font-bold text-stone-800 focus:outline-none focus:ring-2 focus:ring-stone-900/15 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                >
                  {draft.map((_, posIdx) => (
                    <option key={posIdx} value={posIdx}>
                      #{posIdx + 1}
                    </option>
                  ))}
                </select>

                <div
                  className={`flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 transition-opacity ${
                    showInTabs ? 'opacity-100' : 'opacity-65'
                  }`}
                >
                  <div
                    className={`w-9 h-9 rounded-xl ${accent.iconBg} ${accent.iconText} flex items-center justify-center shrink-0`}
                  >
                    {renderCollectionIcon(col.icon, 'w-4 h-4')}
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-stone-900 truncate">
                      {col.name}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                      {col.familyId && col.familyName ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80">
                          <Users className="w-2.5 h-2.5 shrink-0" />
                          <span className="truncate max-w-[140px]">
                            Family: {col.familyName}
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-stone-100 text-stone-600 border border-stone-200/80">
                          Personal
                        </span>
                      )}
                      <span className="text-[11px] text-stone-500">
                        {col.itemCount} {col.itemCount === 1 ? 'item' : 'items'}
                      </span>
                      {!showInTabs && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-stone-200/80 text-stone-600">
                          Hidden
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Right: High-Contrast Arrow Controls & Visibility Switch */}
              <div className="flex items-center justify-end gap-2 sm:gap-2.5 shrink-0 w-full sm:w-auto pt-2 sm:pt-0 border-t border-stone-100 sm:border-t-0">
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    disabled={isFirst}
                    onClick={() => commitReorder(idx, idx - 1)}
                    aria-label={`Move ${col.name} up`}
                    title="Move up"
                    className="p-2 rounded-xl bg-white border border-stone-300 text-stone-700 hover:text-stone-950 hover:bg-stone-100 hover:border-stone-400 disabled:opacity-30 disabled:hover:bg-white disabled:hover:border-stone-300 transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={isLast}
                    onClick={() => commitReorder(idx, idx + 1)}
                    aria-label={`Move ${col.name} down`}
                    title="Move down"
                    className="p-2 rounded-xl bg-white border border-stone-300 text-stone-700 hover:text-stone-950 hover:bg-stone-100 hover:border-stone-400 disabled:opacity-30 disabled:hover:bg-white disabled:hover:border-stone-300 transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={showInTabs}
                  aria-label={`Show ${col.name} in navigation tabs`}
                  onClick={() => handleToggleVisibility(col.id)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-stone-900/20 cursor-pointer ${
                    showInTabs ? 'bg-stone-900' : 'bg-stone-200'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                      showInTabs ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      {/* Footer Auto-Save Status */}
      <div
        aria-live="polite"
        className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-stone-100 text-xs"
      >
        {saveStatus === 'saving' && (
          <span className="inline-flex items-center gap-1.5 text-stone-600 font-medium">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-stone-600 shrink-0" />
            Saving order...
          </span>
        )}

        {saveStatus === 'saved' && (
          <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            All changes saved — synced across desktop &amp; mobile.
          </span>
        )}

        {saveStatus === 'error' && (
          <>
            <span className="inline-flex items-center gap-1.5 text-rose-700 font-medium">
              <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
              Save failed — your order is preserved locally.
            </span>
            <button
              type="button"
              onClick={handleRetrySave}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry Save
            </button>
          </>
        )}

        {saveStatus === 'idle' && (
          <span className="text-[11px] text-stone-500">
            Changes save automatically and sync across desktop &amp; mobile.
          </span>
        )}
      </div>
    </div>
  );
};
