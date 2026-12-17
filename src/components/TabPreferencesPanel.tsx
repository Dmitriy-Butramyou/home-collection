import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  Save,
  Users,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import { getAccentStyle, renderCollectionIcon } from '../lib/collectionUi';
import { sortCollectionsForTabs } from '../lib/statusProgress';
import type { CollectionSummary, TabPreferenceInput } from '../types';

export interface TabPreferencesPanelProps {
  collections: CollectionSummary[];
  onSaved: () => Promise<void> | void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

interface DraftTabRow {
  collection: CollectionSummary;
  showInTabs: boolean;
}

function buildInitialDraft(collections: readonly CollectionSummary[]): DraftTabRow[] {
  return sortCollectionsForTabs(collections).map((collection) => ({
    collection,
    showInTabs: collection.showInTabs !== false,
  }));
}

export const TabPreferencesPanel: React.FC<TabPreferencesPanelProps> = ({
  collections,
  onSaved,
  onNotify,
}) => {
  const [draft, setDraft] = useState<DraftTabRow[]>(() => buildInitialDraft(collections));
  const [isDirty, setIsDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isDirty) {
      setDraft(buildInitialDraft(collections));
      return;
    }

    // Preserve unsaved user edits during background refreshes while keeping
    // metadata fresh, dropping removed collections, and appending newly added ones.
    const byId = new Map(collections.map((col) => [col.id, col]));
    setDraft((prev) => {
      const next: DraftTabRow[] = [];
      const seen = new Set<string>();

      for (const row of prev) {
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

      return next;
    });
  }, [collections, isDirty]);

  const visibleCount = draft.filter((row) => row.showInTabs).length;

  const handleToggleVisibility = (collectionId: string) => {
    setError(null);
    setDraft((prev) =>
      prev.map((row) =>
        row.collection.id === collectionId
          ? { ...row, showInTabs: !row.showInTabs }
          : row
      )
    );
    setIsDirty(true);
  };

  const handleMove = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= draft.length) return;
    setError(null);
    setDraft((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
    setIsDirty(true);
  };

  const handleSetAllVisibility = (showInTabs: boolean) => {
    setError(null);
    const hasChange = draft.some((row) => row.showInTabs !== showInTabs);
    if (!hasChange) return;
    setDraft((prev) => prev.map((row) => ({ ...row, showInTabs })));
    setIsDirty(true);
  };

  const handleSave = async () => {
    if (!isDirty || saving) return;
    setError(null);
    setSaving(true);
    try {
      const payload: TabPreferenceInput[] = draft.map((row, idx) => ({
        collectionId: row.collection.id,
        showInTabs: row.showInTabs,
        sortOrder: idx,
      }));

      await apiRequest<{ tabs: TabPreferenceInput[] }>('/api/preferences/tabs', {
        method: 'PUT',
        body: { tabs: payload },
      });

      await onSaved();
      setIsDirty(false);
      onNotify('Navigation tab settings saved.');
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Failed to save navigation tab settings.'
      );
    } finally {
      setSaving(false);
    }
  };

  if (draft.length === 0) {
    return (
      <div className="py-10 px-4 text-center space-y-3">
        <div className="w-11 h-11 rounded-2xl bg-stone-100 text-stone-500 flex items-center justify-center mx-auto">
          <Layers className="w-5 h-5" />
        </div>
        <div className="space-y-1 max-w-sm mx-auto">
          <p className="text-sm font-semibold text-stone-900">No collections available yet</p>
          <p className="text-xs text-stone-500 leading-relaxed">
            Collections you create or share with a family will appear here so you can pin and order them in your quick-switch navigation bar.
          </p>
        </div>
      </div>
    );
  }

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
            Controls quick-switch tabs in the desktop header and mobile bottom bar.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={saving || visibleCount === draft.length}
            onClick={() => handleSetAllVisibility(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 disabled:opacity-45 text-stone-700 text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <Eye className="w-3.5 h-3.5 text-stone-500" />
            Show All
          </button>
          <button
            type="button"
            disabled={saving || visibleCount === 0}
            onClick={() => handleSetAllVisibility(false)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 disabled:opacity-45 text-stone-700 text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <EyeOff className="w-3.5 h-3.5 text-stone-500" />
            Hide All
          </button>
        </div>
      </div>

      {/* Inline Error Banner */}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Collection Rows */}
      <ul className="space-y-2" aria-label="Collection navigation tabs order">
        {draft.map((row, idx) => {
          const { collection: col, showInTabs } = row;
          const accent = getAccentStyle(col.accentColor);
          const isFirst = idx === 0;
          const isLast = idx === draft.length - 1;

          return (
            <li
              key={col.id}
              className={`flex items-center justify-between gap-3 p-3 sm:p-3.5 rounded-2xl border transition-colors ${
                showInTabs
                  ? 'bg-white border-stone-200/90'
                  : 'bg-stone-50/70 border-stone-200/60'
              }`}
            >
              {/* Left: Icon, Name & Meta */}
              <div
                className={`flex items-center gap-3 min-w-0 flex-1 transition-opacity ${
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
                  </div>
                </div>
              </div>

              {/* Right: Reorder & Visibility Switch */}
              <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                <div className="inline-flex items-center rounded-xl border border-stone-200 bg-stone-50/80 p-0.5">
                  <button
                    type="button"
                    disabled={isFirst || saving}
                    onClick={() => handleMove(idx, -1)}
                    aria-label={`Move ${col.name} up`}
                    title="Move up"
                    className="p-1.5 rounded-lg text-stone-600 hover:text-stone-900 hover:bg-white disabled:opacity-30 disabled:hover:bg-transparent transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={isLast || saving}
                    onClick={() => handleMove(idx, 1)}
                    aria-label={`Move ${col.name} down`}
                    title="Move down"
                    className="p-1.5 rounded-lg text-stone-600 hover:text-stone-900 hover:bg-white disabled:opacity-30 disabled:hover:bg-transparent transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={showInTabs}
                  aria-label={`Show ${col.name} in navigation tabs`}
                  disabled={saving}
                  onClick={() => handleToggleVisibility(col.id)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-stone-900/20 cursor-pointer disabled:opacity-50 ${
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

      {/* Footer Save Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-stone-100">
        <p className="text-[11px] text-stone-500">
          {isDirty
            ? 'You have unsaved tab changes.'
            : 'All navigation tab preferences are up to date.'}
        </p>

        <button
          type="button"
          disabled={!isDirty || saving}
          onClick={handleSave}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
        >
          {saving ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Save className="w-3.5 h-3.5" />
          )}
          {saving ? 'Saving...' : 'Save Tab Settings'}
        </button>
      </div>
    </div>
  );
};
