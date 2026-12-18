import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  Layers,
  Loader2,
  Plus,
  Settings2,
  Users,
} from 'lucide-react';
import { apiRequest, ApiError, downloadAuthenticatedFile } from '../lib/api';
import { getAccentStyle, renderCollectionIcon } from '../lib/collectionUi';
import { sortCollectionsForTabs } from '../lib/statusProgress';
import type { CollectionDetail, CollectionSummary } from '../types';

export interface CollectionsManagementPanelProps {
  collections: CollectionSummary[];
  onOpenCustomize: (collection: CollectionDetail) => void;
  onCreateCollection: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export const CollectionsManagementPanel: React.FC<CollectionsManagementPanelProps> = ({
  collections,
  onOpenCustomize,
  onCreateCollection,
  onNotify,
}) => {
  const orderedCollections = useMemo(
    () => sortCollectionsForTabs(collections),
    [collections]
  );

  const [loadingCustomizeId, setLoadingCustomizeId] = useState<string | null>(null);
  const [exportingCsvId, setExportingCsvId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const handleOpenCustomize = async (col: CollectionSummary) => {
    if (loadingCustomizeId !== null) return;
    setError(null);
    setLoadingCustomizeId(col.id);
    try {
      const res = await apiRequest<{ collection: CollectionDetail }>(
        `/api/collections/${col.id}`
      );
      if (isMountedRef.current) {
        onOpenCustomize(res.collection);
      }
    } catch (err) {
      if (isMountedRef.current) {
        setError(
          err instanceof ApiError
            ? err.message
            : 'Failed to load collection details.'
        );
      }
    } finally {
      if (isMountedRef.current) {
        setLoadingCustomizeId(null);
      }
    }
  };

  const handleExportCsv = async (col: CollectionSummary) => {
    if (exportingCsvId === col.id) return;
    setError(null);
    setExportingCsvId(col.id);
    try {
      await downloadAuthenticatedFile(
        `/api/collections/${col.id}/export-csv`,
        `${col.name}.csv`
      );
      if (isMountedRef.current) {
        onNotify('CSV exported.');
      }
    } catch (err) {
      if (isMountedRef.current) {
        setError(
          err instanceof ApiError ? err.message : 'Failed to export CSV.'
        );
      }
    } finally {
      if (isMountedRef.current) {
        setExportingCsvId(null);
      }
    }
  };

  if (orderedCollections.length === 0) {
    return (
      <div className="py-10 px-4 text-center space-y-4">
        <div className="w-11 h-11 rounded-2xl bg-stone-100 text-stone-500 flex items-center justify-center mx-auto">
          <Layers className="w-5 h-5" />
        </div>
        <div className="space-y-1 max-w-sm mx-auto">
          <p className="text-sm font-semibold text-stone-900">No collections yet</p>
          <p className="text-xs text-stone-500 leading-relaxed">
            Create your first collection to customize its fields, status labels, and export CSV backups at any time.
          </p>
        </div>
        <button
          type="button"
          onClick={onCreateCollection}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          New Collection
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Bar: Count & Create Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-stone-100">
        <div>
          <p className="text-xs font-semibold text-stone-800">
            {orderedCollections.length}{' '}
            {orderedCollections.length === 1 ? 'collection' : 'collections'}
          </p>
          <p className="text-[11px] text-stone-500 mt-0.5">
            Edit collection structure, fields, and status labels, or download CSV backups.
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateCollection}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          New Collection
        </button>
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

      {/* Collections List */}
      <ul className="space-y-2" aria-label="Accessible collections">
        {orderedCollections.map((col) => {
          const accent = getAccentStyle(col.accentColor);
          const isLoadingCustomize = loadingCustomizeId === col.id;
          const isExportingCsv = exportingCsvId === col.id;

          return (
            <li
              key={col.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-white border border-stone-200/90 transition-colors"
            >
              {/* Left: Icon, Name & Metadata */}
              <div className="flex items-center gap-3 min-w-0 flex-1">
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
                    <span className="text-[11px] text-stone-300" aria-hidden="true">
                      •
                    </span>
                    <span className="text-[11px] text-stone-500">
                      {col.fieldCount} {col.fieldCount === 1 ? 'field' : 'fields'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Right: Customize Structure & Export CSV Actions */}
              {col.canEdit && (
                <div className="flex flex-wrap items-center gap-2 shrink-0 pt-2 sm:pt-0 border-t border-stone-100 sm:border-t-0">
                  <button
                    type="button"
                    disabled={loadingCustomizeId !== null}
                    onClick={() => handleOpenCustomize(col)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-stone-200 hover:bg-stone-50 hover:border-stone-300 disabled:opacity-50 text-stone-700 text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    {isLoadingCustomize ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-stone-600" />
                    ) : (
                      <Settings2 className="w-3.5 h-3.5 text-stone-500" />
                    )}
                    Customize Structure
                  </button>

                  <button
                    type="button"
                    disabled={isExportingCsv}
                    onClick={() => handleExportCsv(col)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-stone-200 hover:bg-stone-50 hover:border-stone-300 disabled:opacity-50 text-stone-700 text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    {isExportingCsv ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-stone-600" />
                    ) : (
                      <Download className="w-3.5 h-3.5 text-stone-500" />
                    )}
                    Export CSV
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
};
