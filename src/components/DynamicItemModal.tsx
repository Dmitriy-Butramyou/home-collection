import React, { useState } from 'react';
import {
  AlertCircle,
  Edit3,
  ExternalLink,
  EyeOff,
  Loader2,
  Save,
  Trash2,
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
import { isDynamicSelectField } from '../lib/fieldCatalog';
import type { CollectionDetail, CollectionField, CollectionItem } from '../types';
import { CoverImage } from './CoverImage';
import { CreatableSelectInput } from './CreatableSelectInput';
import { ImageFieldInput } from './ImageFieldInput';
import { MemberStatusTrackers } from './MemberStatusTrackers';

interface DynamicItemModalProps {
  collection: CollectionDetail;
  item: CollectionItem | null; // null = create mode
  fieldSuggestions?: Record<string, string[]>;
  onClose: () => void;
  onSaved: (item: CollectionItem, isNew: boolean) => void;
  onDeleted: (itemId: string) => void;
  onUpdateStatus: (
    itemId: string,
    userId: string,
    statusLabelId: string,
    completedAt?: string | null
  ) => Promise<void>;
}

function buildInitialFormData(
  fields: CollectionField[],
  item: CollectionItem | null
): Record<string, string | boolean> {
  const result: Record<string, string | boolean> = {};
  for (const f of fields) {
    const existing = item?.data?.[f.fieldKey];
    if (f.fieldType === 'boolean') {
      result[f.fieldKey] = Boolean(existing);
    } else if (existing !== null && existing !== undefined) {
      result[f.fieldKey] = String(existing);
    } else {
      result[f.fieldKey] = '';
    }
  }
  return result;
}

export const DynamicItemModal: React.FC<DynamicItemModalProps> = ({
  collection,
  item,
  fieldSuggestions,
  onClose,
  onSaved,
  onDeleted,
  onUpdateStatus,
}) => {
  const isCreate = item === null;
  const [isEditing, setIsEditing] = useState(isCreate);
  const [formData, setFormData] = useState<Record<string, string | boolean>>(() =>
    buildInitialFormData(collection.fields, item)
  );
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const titleField = getPrimaryTitleField(collection.fields);
  const coverField = getCoverField(collection.fields);
  const accent = getAccentStyle(collection.accentColor);

  const displayTitle =
    (!isCreate && titleField && item?.data?.[titleField.fieldKey]
      ? String(item.data[titleField.fieldKey])
      : '') || (isCreate ? `Add Item to ${collection.name}` : 'Item Details');

  const coverUrl =
    !isCreate && coverField && typeof item?.data?.[coverField.fieldKey] === 'string'
      ? String(item.data[coverField.fieldKey])
      : '';

  const localCoverUrl =
    !isCreate && coverField && item?.localImages?.[coverField.fieldKey]
      ? item.localImages[coverField.fieldKey]
      : undefined;

  const setFieldValue = (key: string, val: string | boolean) => {
    setFormData((prev) => ({ ...prev, [key]: val }));
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setSaving(true);

    try {
      const payloadData: Record<string, unknown> = {};
      for (const f of collection.fields) {
        const val = formData[f.fieldKey];
        if (f.fieldType === 'boolean') {
          payloadData[f.fieldKey] = Boolean(val);
        } else if (typeof val === 'string' && val.trim() !== '') {
          payloadData[f.fieldKey] =
            f.fieldType === 'number' || f.fieldType === 'currency'
              ? Number(val.trim().replace(',', '.'))
              : val.trim();
        } else {
          payloadData[f.fieldKey] = null;
        }
      }

      if (isCreate) {
        const res = await apiRequest<{ item: CollectionItem }>(
          `/api/collections/${collection.id}/items`,
          {
            method: 'POST',
            body: { data: payloadData },
          }
        );
        onSaved(res.item, true);
      } else {
        const res = await apiRequest<{ item: CollectionItem }>(
          `/api/collections/${collection.id}/items/${item.id}`,
          {
            method: 'PUT',
            body: { data: payloadData },
          }
        );
        onSaved(res.item, false);
        setIsEditing(false);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        if (err.fieldErrors) setFieldErrors(err.fieldErrors);
      } else {
        setError('Failed to save item.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!item) return;
    setDeleting(true);
    setError(null);
    try {
      await apiRequest(`/api/collections/${collection.id}/items/${item.id}`, {
        method: 'DELETE',
      });
      onDeleted(item.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete item.');
      setDeleting(false);
    }
  };

  const renderFieldInput = (field: CollectionField) => {
    const val = formData[field.fieldKey];
    const strVal = typeof val === 'string' ? val : '';
    const fieldErr = fieldErrors[field.fieldKey];
    const isDynamicSelect = isDynamicSelectField(field);

    return (
      <div key={field.fieldKey} className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={isDynamicSelect ? `field-${field.fieldKey}` : undefined}
            className="text-xs font-semibold text-stone-700 flex items-center gap-1.5"
          >
            {field.label}
            {field.isRequired && <span className="text-rose-500">*</span>}
          </label>
          {field.hiddenFromGuests && (
            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-full">
              <EyeOff className="w-2.5 h-2.5" />
              Hidden from Guests
            </span>
          )}
        </div>

        {field.fieldType === 'image' ? (
          <ImageFieldInput
            collectionId={collection.id}
            value={strVal}
            localPreviewUrl={
              item &&
              typeof item.data?.[field.fieldKey] === 'string' &&
              strVal.trim() === String(item.data[field.fieldKey]).trim()
                ? item.localImages?.[field.fieldKey]
                : undefined
            }
            onChange={(url) => setFieldValue(field.fieldKey, url)}
          />
        ) : field.fieldType === 'textarea' ? (
          <textarea
            value={strVal}
            onChange={(e) => setFieldValue(field.fieldKey, e.target.value)}
            required={field.isRequired}
            rows={3}
            className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:bg-white"
          />
        ) : field.fieldType === 'select' ? (
          <select
            value={strVal}
            onChange={(e) => setFieldValue(field.fieldKey, e.target.value)}
            required={field.isRequired}
            className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:bg-white"
          >
            <option value="">Select {field.label}...</option>
            {field.options.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        ) : field.fieldType === 'boolean' ? (
          <label className="inline-flex items-center gap-2.5 px-3 py-2 rounded-xl bg-stone-50 border border-stone-200 cursor-pointer text-sm text-stone-700">
            <input
              type="checkbox"
              checked={Boolean(val)}
              onChange={(e) => setFieldValue(field.fieldKey, e.target.checked)}
              className="rounded border-stone-300 text-stone-900 focus:ring-stone-900"
            />
            <span>{Boolean(val) ? 'Yes' : 'No'}</span>
          </label>
        ) : field.fieldType === 'date' ? (
          <input
            type="date"
            value={strVal}
            onChange={(e) => setFieldValue(field.fieldKey, e.target.value)}
            required={field.isRequired}
            className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:bg-white"
          />
        ) : field.fieldType === 'number' || field.fieldType === 'currency' ? (
          <input
            type="number"
            step={field.fieldType === 'currency' ? '0.01' : 'any'}
            value={strVal}
            onChange={(e) => setFieldValue(field.fieldKey, e.target.value)}
            required={field.isRequired}
            placeholder={field.fieldType === 'currency' ? '0.00' : '0'}
            className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:bg-white"
          />
        ) : field.fieldType === 'url' ? (
          <input
            type="url"
            value={strVal}
            onChange={(e) => setFieldValue(field.fieldKey, e.target.value)}
            required={field.isRequired}
            placeholder="https://..."
            className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:bg-white"
          />
        ) : isDynamicSelect ? (
          <CreatableSelectInput
            id={`field-${field.fieldKey}`}
            label={field.label}
            value={strVal}
            options={fieldSuggestions?.[field.fieldKey] ?? []}
            required={field.isRequired}
            onChange={(nextVal) => setFieldValue(field.fieldKey, nextVal)}
          />
        ) : (
          <input
            type="text"
            value={strVal}
            onChange={(e) => setFieldValue(field.fieldKey, e.target.value)}
            required={field.isRequired}
            className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:bg-white"
          />
        )}

        {fieldErr && <p className="text-xs text-rose-600 font-medium">{fieldErr}</p>}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-950/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white border border-stone-200 rounded-3xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-stone-100 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
              {collection.name}
            </p>
            <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-stone-900 truncate">
              {isEditing ? (isCreate ? 'New Item' : `Edit ${displayTitle}`) : displayTitle}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isEditing && collection.canEdit && (
              <button
                type="button"
                onClick={() => {
                  setFormData(buildInitialFormData(collection.fields, item));
                  setIsEditing(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-stone-400 hover:text-stone-900 hover:bg-stone-100 transition-colors cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {isEditing ? (
            <form id="dynamic-item-form" onSubmit={handleSave} className="space-y-4">
              {collection.fields.map((field) => renderFieldInput(field))}
            </form>
          ) : (
            <div className="space-y-6">
              {/* Top hero: cover + primary metadata */}
              <div className="flex flex-col sm:flex-row gap-5">
                {coverField && (
                  <div className="w-full sm:w-48 h-60 sm:h-64 rounded-2xl overflow-hidden bg-stone-50 border border-stone-200/80 p-3 shrink-0 flex items-center justify-center">
                    {localCoverUrl || coverUrl ? (
                      <CoverImage
                        localSrc={localCoverUrl}
                        fallbackSrc={coverUrl}
                        alt={displayTitle}
                        className="max-w-full max-h-full w-auto h-auto object-contain rounded-lg shadow-sm"
                      />
                    ) : (
                      <div
                        className={`w-14 h-14 rounded-2xl flex items-center justify-center ${accent.iconBg} ${accent.iconText}`}
                      >
                        {renderCollectionIcon(collection.icon, 'w-7 h-7')}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3 content-start">
                  {collection.fields
                    .filter(
                      (f) =>
                        f.fieldKey !== coverField?.fieldKey &&
                        f.fieldType !== 'textarea' &&
                        f.fieldType !== 'image'
                    )
                    .map((field) => {
                      const rawVal = item?.data?.[field.fieldKey];
                      const formatted = formatFieldValue(field, rawVal);
                      if (!formatted) return null;

                      return (
                        <div
                          key={field.fieldKey}
                          className="bg-stone-50/90 border border-stone-200/70 rounded-xl px-3.5 py-2.5"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                              {field.label}
                            </span>
                            {field.hiddenFromGuests && (
                              <span title="Hidden from Guests">
                                <EyeOff className="w-3 h-3 text-amber-600" />
                              </span>
                            )}
                          </div>
                          {field.fieldType === 'url' ? (
                            <a
                              href={String(rawVal)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-0.5 inline-flex items-center gap-1 text-sm font-medium text-sky-700 hover:underline break-all"
                            >
                              Open Link
                              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                            </a>
                          ) : (
                            <p className="mt-0.5 text-sm font-semibold text-stone-900 break-words">
                              {formatted}
                            </p>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>

              {/* Additional image fields (if user added custom image fields) */}
              {collection.fields
                .filter((f) => f.fieldType === 'image' && f.fieldKey !== coverField?.fieldKey)
                .map((field) => {
                  const url = item?.data?.[field.fieldKey];
                  if (!url || typeof url !== 'string') return null;
                  const localUrl = item?.localImages?.[field.fieldKey];
                  return (
                    <div key={field.fieldKey} className="space-y-1.5">
                      <p className="text-xs font-bold uppercase tracking-wider text-stone-500">
                        {field.label}
                      </p>
                      <CoverImage
                        localSrc={localUrl}
                        fallbackSrc={url}
                        alt={field.label}
                        className="max-h-64 rounded-2xl border border-stone-200 object-contain bg-stone-50"
                      />
                    </div>
                  );
                })}

              {/* Long text / notes fields */}
              {collection.fields
                .filter((f) => f.fieldType === 'textarea')
                .map((field) => {
                  const val = item?.data?.[field.fieldKey];
                  if (!val || typeof val !== 'string' || !val.trim()) return null;
                  return (
                    <div
                      key={field.fieldKey}
                      className="bg-stone-50/80 border border-stone-200/70 rounded-2xl p-4 space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-stone-600">
                          {field.label}
                        </h4>
                        {field.hiddenFromGuests && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-full">
                            <EyeOff className="w-2.5 h-2.5" />
                            Hidden from Guests
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-stone-700 whitespace-pre-wrap leading-relaxed">
                        {val}
                      </p>
                    </div>
                  );
                })}

              {/* Member Status Trackers */}
              {collection.statusTrackingEnabled && item && item.memberStatuses.length > 0 && (
                <MemberStatusTrackers
                  trackerName={collection.statusTrackerName}
                  statuses={item.memberStatuses}
                  statusLabels={collection.statusLabels}
                  canEdit={collection.canEdit}
                  onUpdateStatus={(userId, statusLabelId, completedAt) =>
                    onUpdateStatus(item.id, userId, statusLabelId, completedAt)
                  }
                />
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-stone-100 bg-stone-50/60 flex items-center justify-between gap-3 shrink-0">
          {!isCreate && collection.canEdit ? (
            confirmDelete ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleDelete}
                  className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                >
                  {deleting ? 'Deleting...' : 'Confirm Delete'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-3 py-1.5 rounded-xl bg-stone-200 hover:bg-stone-300 text-stone-700 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-rose-600 hover:bg-rose-50 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            )
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            {isEditing ? (
              <>
                <button
                  type="button"
                  onClick={() => (isCreate ? onClose() : setIsEditing(false))}
                  className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  form="dynamic-item-form"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  {saving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  {saving ? 'Saving...' : isCreate ? 'Add Item' : 'Save Changes'}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold cursor-pointer"
              >
                Done
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
