import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  EyeOff,
  Loader2,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import {
  COLLECTION_ICONS,
  getAccentStyle,
  renderCollectionIcon,
} from '../lib/collectionUi';
import {
  ALLOWED_FIELD_TYPES,
  ALLOWED_STATUS_COLORS,
  buildFieldsFromPreset,
  COLLECTION_PRESETS,
  generateCustomFieldKey,
  STANDARD_FIELD_CATALOG,
  type CollectionPreset,
  type FieldType,
  type StatusColor,
} from '../lib/fieldCatalog';
import type {
  BasicFamily,
  CollectionDetail,
  CollectionField,
  StatusLabel,
} from '../types';

interface CollectionBuilderModalProps {
  existingCollection?: CollectionDetail | null;
  families: BasicFamily[];
  onClose: () => void;
  onSaved: (collection: CollectionDetail, isNew: boolean) => void;
  onDeleted?: (collectionId: string) => void;
}

const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: 'Short Text',
  textarea: 'Long Text',
  number: 'Number',
  currency: 'Currency / Price',
  date: 'Date',
  select: 'Dropdown Choice',
  boolean: 'Yes / No',
  url: 'Web Link (URL)',
  image: 'Photo / Image',
};

export const CollectionBuilderModal: React.FC<CollectionBuilderModalProps> = ({
  existingCollection,
  families,
  onClose,
  onSaved,
  onDeleted,
}) => {
  const isEdit = Boolean(existingCollection);

  const defaultPreset = COLLECTION_PRESETS[0];
  const [name, setName] = useState(existingCollection?.name || '');
  const [description, setDescription] = useState(existingCollection?.description || '');
  const [icon, setIcon] = useState(existingCollection?.icon || defaultPreset.icon);
  const [accentColor, setAccentColor] = useState<StatusColor>(
    (existingCollection?.accentColor as StatusColor) || defaultPreset.accentColor
  );
  const [familyId, setFamilyId] = useState<string>(existingCollection?.familyId || '');

  const [fields, setFields] = useState<CollectionField[]>(() =>
    existingCollection
      ? existingCollection.fields.map((f) => ({ ...f, options: [...f.options] }))
      : buildFieldsFromPreset(COLLECTION_PRESETS[4]) // Start clean with Name + Cover unless user clicks preset
  );

  const [statusTrackingEnabled, setStatusTrackingEnabled] = useState(
    existingCollection?.statusTrackingEnabled ?? false
  );
  const [statusTrackerName, setStatusTrackerName] = useState(
    existingCollection?.statusTrackerName || 'Status'
  );
  const [statusLabels, setStatusLabels] = useState<StatusLabel[]>(() =>
    existingCollection && existingCollection.statusLabels.length > 0
      ? existingCollection.statusLabels.map((l) => ({ ...l }))
      : [
          { label: 'Not Started', color: 'stone', isDefault: true, tracksCompletionDate: false, sortOrder: 0 },
          { label: 'In Progress', color: 'amber', isDefault: false, tracksCompletionDate: false, sortOrder: 1 },
          { label: 'Completed', color: 'emerald', isDefault: false, tracksCompletionDate: true, sortOrder: 2 },
        ]
  );

  // Add Custom Field inline state
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customLabel, setCustomLabel] = useState('');
  const [customType, setCustomType] = useState<FieldType>('text');
  const [customOptionsText, setCustomOptionsText] = useState('');
  const [customHiddenFromGuests, setCustomHiddenFromGuests] = useState(false);

  // Save/Delete state
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeCatalogKeys = new Set(fields.map((f) => f.fieldKey));

  const applyPreset = (preset: CollectionPreset) => {
    if (!name.trim()) {
      setName(preset.id === 'blank' ? '' : preset.name);
    }
    setIcon(preset.icon);
    setAccentColor(preset.accentColor);
    setFields(buildFieldsFromPreset(preset));
    setStatusTrackingEnabled(preset.statusTrackingEnabled);
    setStatusTrackerName(preset.statusTrackerName);
    setStatusLabels(
      preset.statusLabels.map((l, idx) => ({
        ...l,
        sortOrder: idx,
      }))
    );
  };

  const toggleStandardField = (catalogKey: string) => {
    if (activeCatalogKeys.has(catalogKey)) {
      if (fields.length <= 1) return; // keep at least 1 field
      setFields((prev) => prev.filter((f) => f.fieldKey !== catalogKey));
      return;
    }
    const entry = STANDARD_FIELD_CATALOG.find((c) => c.key === catalogKey);
    if (!entry) return;
    setFields((prev) => [
      ...prev,
      {
        fieldKey: entry.key,
        catalogKey: entry.key,
        label: entry.label,
        fieldType: entry.fieldType,
        options: entry.defaultOptions ? [...entry.defaultOptions] : [],
        isRequired: Boolean(entry.defaultRequired),
        hiddenFromGuests: entry.suggestedHiddenFromGuests,
        showOnCard: entry.showOnCard,
        isFilterable: entry.isFilterable,
        sortOrder: prev.length,
      },
    ]);
  };

  const handleAddCustomField = () => {
    const trimmed = customLabel.trim();
    if (!trimmed) return;
    const fieldKey = generateCustomFieldKey(
      trimmed,
      fields.map((f) => f.fieldKey)
    );
    const options =
      customType === 'select'
        ? customOptionsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [];

    setFields((prev) => [
      ...prev,
      {
        fieldKey,
        catalogKey: null,
        label: trimmed,
        fieldType: customType,
        options,
        isRequired: false,
        hiddenFromGuests: customHiddenFromGuests,
        showOnCard: customType !== 'textarea',
        isFilterable: customType === 'select' || customType === 'boolean',
        sortOrder: prev.length,
      },
    ]);

    setCustomLabel('');
    setCustomType('text');
    setCustomOptionsText('');
    setCustomHiddenFromGuests(false);
    setShowCustomForm(false);
  };

  const updateField = (idx: number, patch: Partial<CollectionField>) => {
    setFields((prev) => prev.map((f, i) => (i === idx ? { ...f, ...patch } : f)));
  };

  const moveField = (idx: number, direction: -1 | 1) => {
    const target = idx + direction;
    if (target < 0 || target >= fields.length) return;
    setFields((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const removeField = (idx: number) => {
    if (fields.length <= 1) return;
    setFields((prev) => prev.filter((_, i) => i !== idx));
  };

  const updateStatusLabel = (idx: number, patch: Partial<StatusLabel>) => {
    setStatusLabels((prev) =>
      prev.map((s, i) => {
        if (patch.isDefault === true) {
          return i === idx ? { ...s, ...patch, isDefault: true } : { ...s, isDefault: false };
        }
        return i === idx ? { ...s, ...patch } : s;
      })
    );
  };

  const addStatusLabel = () => {
    setStatusLabels((prev) => [
      ...prev,
      {
        label: 'New Status',
        color: 'sky',
        isDefault: prev.length === 0,
        tracksCompletionDate: false,
        sortOrder: prev.length,
      },
    ]);
  };

  const removeStatusLabel = (idx: number) => {
    if (statusLabels.length <= 1) return;
    setStatusLabels((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      if (!next.some((l) => l.isDefault) && next.length > 0) {
        next[0] = { ...next[0], isDefault: true };
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError('Please enter a collection name.');
      return;
    }
    if (fields.length === 0) {
      setError('Please include at least one field.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        description: description.trim(),
        icon,
        accentColor,
        familyId: familyId || null,
        statusTrackingEnabled,
        statusTrackerName: statusTrackerName.trim() || 'Status',
        fields: fields.map((f, idx) => ({
          id: f.id,
          fieldKey: f.fieldKey,
          catalogKey: f.catalogKey ?? null,
          label: f.label.trim() || f.fieldKey,
          fieldType: f.fieldType,
          options: f.options,
          isRequired: f.isRequired,
          hiddenFromGuests: f.hiddenFromGuests,
          showOnCard: f.showOnCard,
          isFilterable: f.isFilterable,
          sortOrder: idx,
        })),
        statusLabels: statusLabels.map((l, idx) => ({
          id: l.id,
          label: l.label.trim() || 'Status',
          color: l.color,
          isDefault: l.isDefault,
          tracksCompletionDate: l.tracksCompletionDate,
          sortOrder: idx,
        })),
      };

      if (isEdit && existingCollection) {
        const res = await apiRequest<{ collection: CollectionDetail }>(
          `/api/collections/${existingCollection.id}`,
          {
            method: 'PUT',
            body: payload,
          }
        );
        onSaved(res.collection, false);
      } else {
        const res = await apiRequest<{ collection: CollectionDetail }>('/api/collections', {
          method: 'POST',
          body: payload,
        });
        onSaved(res.collection, true);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save collection.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCollection = async () => {
    if (!existingCollection || !onDeleted) return;
    setDeleting(true);
    setError(null);
    try {
      await apiRequest(`/api/collections/${existingCollection.id}`, {
        method: 'DELETE',
      });
      onDeleted(existingCollection.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete collection.');
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-950/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white border border-stone-200 rounded-3xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-stone-100 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="font-editorial text-2xl sm:text-3xl font-semibold text-stone-900">
              {isEdit ? 'Customize Collection Structure' : 'Create New Collection'}
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Choose standard fields, add custom typed fields, set guest privacy, and configure member status trackers.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-stone-400 hover:text-stone-900 hover:bg-stone-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form */}
        <form
          id="collection-builder-form"
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto p-6 space-y-8"
        >
          {error && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {/* Starter Presets (Create only) */}
          {!isEdit && (
            <section className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-600">
                <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                Quick Starter Presets
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {COLLECTION_PRESETS.map((preset) => {
                  const style = getAccentStyle(preset.accentColor);
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className="text-left p-3 rounded-xl border border-stone-200 hover:border-stone-400 bg-stone-50/70 hover:bg-white transition-all cursor-pointer space-y-1.5"
                    >
                      <div
                        className={`w-7 h-7 rounded-lg flex items-center justify-center ${style.iconBg} ${style.iconText}`}
                      >
                        {renderCollectionIcon(preset.icon, 'w-4 h-4')}
                      </div>
                      <p className="text-xs font-semibold text-stone-900 leading-tight">
                        {preset.name}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* 1. Basics & Visibility */}
          <section className="space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-stone-600">
              1. Basics &amp; Sharing
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Collection Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Living Room Bookshelf, Vinyl Crate..."
                  required
                  maxLength={100}
                  className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Visibility
                </label>
                <select
                  value={familyId}
                  onChange={(e) => setFamilyId(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:bg-white"
                >
                  <option value="">Personal (only visible to you)</option>
                  {families.map((fam) => (
                    <option key={fam.id} value={fam.id}>
                      Shared with Family: {fam.name}
                    </option>
                  ))}
                </select>
                {families.length === 0 && (
                  <p className="text-[11px] text-stone-400 mt-1 flex items-center gap-1">
                    <Users className="w-3 h-3" />
                    Create or join a Family anytime to share collections.
                  </p>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Description
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional short note about this collection"
                maxLength={500}
                className="w-full px-3.5 py-2 bg-stone-50 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:bg-white"
              />
            </div>

            {/* Icon & Accent Color */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">Icon</label>
                <div className="flex flex-wrap gap-1.5">
                  {COLLECTION_ICONS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setIcon(item.id)}
                      title={item.label}
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-all cursor-pointer ${
                        icon === item.id
                          ? 'bg-stone-900 text-amber-300 border-stone-900 shadow-xs'
                          : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
                      }`}
                    >
                      {renderCollectionIcon(item.id, 'w-4 h-4')}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                  Accent Color
                </label>
                <div className="flex flex-wrap gap-2">
                  {ALLOWED_STATUS_COLORS.map((color) => {
                    const style = getAccentStyle(color);
                    return (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setAccentColor(color)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold capitalize cursor-pointer transition-all ${style.badgeBg} ${style.badgeText} ${style.badgeBorder} ${
                          accentColor === color ? `ring-2 ${style.ring}` : 'opacity-75 hover:opacity-100'
                        }`}
                      >
                        <span className={`w-2.5 h-2.5 rounded-full ${style.dot}`} />
                        {color}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* 2. Standard Field Catalog Picker */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-stone-600">
                2. Standard Fields Catalog
              </h3>
              <span className="text-[11px] text-stone-400">Click to include or remove</span>
            </div>

            <div className="flex flex-wrap gap-1.5 p-3.5 rounded-2xl bg-stone-50 border border-stone-200/80">
              {STANDARD_FIELD_CATALOG.map((entry) => {
                const selected = activeCatalogKeys.has(entry.key);
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={() => toggleStandardField(entry.key)}
                    title={entry.description}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-all cursor-pointer ${
                      selected
                        ? 'bg-stone-900 text-white border-stone-900 shadow-xs'
                        : 'bg-white text-stone-700 border-stone-200 hover:border-stone-400'
                    }`}
                  >
                    {selected && <Check className="w-3 h-3 text-amber-300" />}
                    <span>{entry.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 3. Active Fields & Custom Fields */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-stone-600">
                3. Active Fields ({fields.length})
              </h3>
              <button
                type="button"
                onClick={() => setShowCustomForm((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Custom Field
              </button>
            </div>

            {showCustomForm && (
              <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1">
                      Custom Field Label
                    </label>
                    <input
                      type="text"
                      value={customLabel}
                      onChange={(e) => setCustomLabel(e.target.value)}
                      placeholder="e.g. Shelf Location, Pressing Plant, Signed"
                      className="w-full px-3 py-2 bg-white border border-stone-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1">
                      Field Type
                    </label>
                    <select
                      value={customType}
                      onChange={(e) => setCustomType(e.target.value as FieldType)}
                      className="w-full px-3 py-2 bg-white border border-stone-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                    >
                      {ALLOWED_FIELD_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {FIELD_TYPE_LABELS[t]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {customType === 'select' && (
                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1">
                      Dropdown Choices (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={customOptionsText}
                      onChange={(e) => setCustomOptionsText(e.target.value)}
                      placeholder="Mint, Very Good, Fair"
                      className="w-full px-3 py-2 bg-white border border-stone-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={customHiddenFromGuests}
                      onChange={(e) => setCustomHiddenFromGuests(e.target.checked)}
                      className="rounded border-stone-300"
                    />
                    Hide this field from Guests
                  </label>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowCustomForm(false)}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium text-stone-600 hover:bg-stone-200/60 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleAddCustomField}
                      disabled={!customLabel.trim()}
                      className="px-3.5 py-1.5 rounded-lg bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                    >
                      Add Field
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-2">
              {fields.map((field, idx) => (
                <div
                  key={field.fieldKey}
                  className="p-3.5 rounded-2xl bg-white border border-stone-200/90 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    {/* Reorder */}
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveField(idx, -1)}
                        className="p-1 rounded-lg text-stone-400 hover:text-stone-900 hover:bg-stone-100 disabled:opacity-30 cursor-pointer"
                        title="Move up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === fields.length - 1}
                        onClick={() => moveField(idx, 1)}
                        className="p-1 rounded-lg text-stone-400 hover:text-stone-900 hover:bg-stone-100 disabled:opacity-30 cursor-pointer"
                        title="Move down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Editable Label */}
                    <input
                      type="text"
                      value={field.label}
                      onChange={(e) => updateField(idx, { label: e.target.value })}
                      className="flex-1 min-w-[140px] px-2.5 py-1.5 bg-stone-50 border border-stone-200 rounded-lg text-xs font-semibold text-stone-900 focus:outline-none focus:bg-white focus:border-stone-400"
                    />

                    {/* Type badge / selector */}
                    {field.catalogKey ? (
                      <span className="px-2 py-1 rounded-lg bg-stone-100 text-stone-600 text-[11px] font-medium">
                        {FIELD_TYPE_LABELS[field.fieldType]}
                      </span>
                    ) : (
                      <select
                        value={field.fieldType}
                        onChange={(e) =>
                          updateField(idx, { fieldType: e.target.value as FieldType })
                        }
                        className="px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold"
                      >
                        {ALLOWED_FIELD_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {FIELD_TYPE_LABELS[t]}
                          </option>
                        ))}
                      </select>
                    )}

                    <button
                      type="button"
                      disabled={fields.length <= 1}
                      onClick={() => removeField(idx)}
                      className="p-1.5 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-30 cursor-pointer"
                      title="Remove field"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Select options editor */}
                  {field.fieldType === 'select' && (
                    <div>
                      <input
                        type="text"
                        value={field.options.join(', ')}
                        onChange={(e) =>
                          updateField(idx, {
                            options: e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          })
                        }
                        placeholder="Dropdown options separated by commas..."
                        className="w-full px-2.5 py-1.5 bg-stone-50 border border-stone-200 rounded-lg text-xs text-stone-700"
                      />
                    </div>
                  )}

                  {/* Field toggles */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-stone-600 pl-1">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={field.isRequired}
                        onChange={(e) => updateField(idx, { isRequired: e.target.checked })}
                        className="rounded border-stone-300"
                      />
                      Required
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={field.showOnCard}
                        onChange={(e) => updateField(idx, { showOnCard: e.target.checked })}
                        className="rounded border-stone-300"
                      />
                      Show on Card
                    </label>
                    {field.fieldType !== 'image' && field.fieldType !== 'textarea' && (
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={field.isFilterable}
                          onChange={(e) => updateField(idx, { isFilterable: e.target.checked })}
                          className="rounded border-stone-300"
                        />
                        Filterable
                      </label>
                    )}
                    <label
                      className={`inline-flex items-center gap-1.5 cursor-pointer px-2 py-0.5 rounded-full border transition-colors ${
                        field.hiddenFromGuests
                          ? 'bg-amber-50 border-amber-200 text-amber-900 font-semibold'
                          : 'border-transparent text-stone-500'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={field.hiddenFromGuests}
                        onChange={(e) =>
                          updateField(idx, { hiddenFromGuests: e.target.checked })
                        }
                        className="rounded border-stone-300"
                      />
                      <EyeOff className="w-3 h-3" />
                      Hide from Guests
                    </label>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 4. Per-Member Status Tracker */}
          <section className="space-y-3 pt-2 border-t border-stone-100">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-stone-600">
                  4. Per-Member Status Trackers
                </h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  Automatically tracks one status per family member (scales when new members join). Hidden from Guests.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-stone-800 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={statusTrackingEnabled}
                  onChange={(e) => setStatusTrackingEnabled(e.target.checked)}
                  className="rounded border-stone-300 w-4 h-4"
                />
                Enable
              </label>
            </div>

            {statusTrackingEnabled && (
              <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200/80 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Tracker Name
                  </label>
                  <input
                    type="text"
                    value={statusTrackerName}
                    onChange={(e) => setStatusTrackerName(e.target.value)}
                    placeholder="e.g. Reading Status, Watch Status, Play Status"
                    maxLength={60}
                    className="w-full sm:w-80 px-3 py-2 bg-white border border-stone-200 rounded-xl text-xs font-medium"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-stone-700">Status Labels</span>
                    <button
                      type="button"
                      onClick={addStatusLabel}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-stone-700 hover:text-stone-950 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Status
                    </button>
                  </div>

                  {statusLabels.map((sl, idx) => (
                    <div
                      key={sl.id || `new-${idx}`}
                      className="flex flex-wrap items-center gap-2 bg-white border border-stone-200 rounded-xl p-2.5"
                    >
                      <input
                        type="text"
                        value={sl.label}
                        onChange={(e) => updateStatusLabel(idx, { label: e.target.value })}
                        placeholder="Status label"
                        maxLength={50}
                        className="flex-1 min-w-[120px] px-2.5 py-1.5 bg-stone-50 border border-stone-200 rounded-lg text-xs font-semibold"
                      />

                      <select
                        value={sl.color}
                        onChange={(e) =>
                          updateStatusLabel(idx, { color: e.target.value as StatusColor })
                        }
                        className="px-2 py-1.5 bg-stone-50 border border-stone-200 rounded-lg text-xs capitalize"
                      >
                        {ALLOWED_STATUS_COLORS.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>

                      <label className="inline-flex items-center gap-1 text-[11px] text-stone-600 cursor-pointer">
                        <input
                          type="radio"
                          name="default-status-label"
                          checked={sl.isDefault}
                          onChange={() => updateStatusLabel(idx, { isDefault: true })}
                        />
                        Default
                      </label>

                      <label className="inline-flex items-center gap-1 text-[11px] text-stone-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={sl.tracksCompletionDate}
                          onChange={(e) =>
                            updateStatusLabel(idx, { tracksCompletionDate: e.target.checked })
                          }
                          className="rounded border-stone-300"
                        />
                        Track Date
                      </label>

                      <button
                        type="button"
                        disabled={statusLabels.length <= 1}
                        onClick={() => removeStatusLabel(idx)}
                        className="p-1 rounded-lg text-stone-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </form>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-stone-100 bg-stone-50/70 flex items-center justify-between gap-3 shrink-0">
          {isEdit && existingCollection && onDeleted ? (
            confirmDelete ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleDeleteCollection}
                  className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                >
                  {deleting ? 'Deleting...' : 'Confirm Delete Collection'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-3 py-1.5 rounded-xl bg-stone-200 text-stone-700 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-rose-600 hover:bg-rose-50 text-xs font-semibold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Collection
              </button>
            )
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="collection-builder-form"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              {saving ? 'Saving...' : isEdit ? 'Save Structure' : 'Create Collection'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
