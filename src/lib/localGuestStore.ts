import {
  validateItemDataAgainstFields,
  type CollectionFieldDefinition,
  type StatusColor,
} from './fieldCatalog';
import { buildStatusOverview } from './statusProgress';
import type {
  AuthPrincipal,
  CollectionDetail,
  CollectionField,
  CollectionItem,
  CollectionSummary,
  CurrencyFieldSummary,
  ItemsResponse,
  MemberStatusEntry,
  StatusLabel,
  TabPreferenceInput,
} from '../types';

const LOCAL_GUEST_ACTIVE_KEY = 'hc_local_guest_active';
const LOCAL_GUEST_DATA_KEY = 'hc_local_guest_data_v1';

export const LOCAL_GUEST_USER_ID = '00000000-0000-4000-8000-000000000001';

export const LOCAL_GUEST_PRINCIPAL: AuthPrincipal = {
  type: 'local_guest',
  id: LOCAL_GUEST_USER_ID,
  username: 'local-guest',
  displayName: 'Local Guest',
};

export interface LocalGuestPendingMigration {
  email?: string;
  username?: string;
  createdAt: string;
}

export interface LocalStoredCollection {
  id: string;
  name: string;
  description: string;
  icon: string;
  accentColor: string;
  statusTrackingEnabled: boolean;
  statusTrackerName: string;
  fields: Array<CollectionField & { id: string }>;
  statusLabels: Array<StatusLabel & { id: string }>;
  createdAt: string;
  updatedAt: string;
}

export interface LocalStoredItemStatus {
  statusLabelId: string | null;
  completedAt: string | null;
  updatedAt: string | null;
}

export interface LocalStoredItem {
  id: string;
  collectionId: string;
  data: Record<string, unknown>;
  status: LocalStoredItemStatus | null;
  createdAt: string;
  updatedAt: string;
}

export interface LocalGuestStoreData {
  version: 1;
  pendingMigrationFor: LocalGuestPendingMigration | null;
  collections: LocalStoredCollection[];
  itemsByCollection: Record<string, LocalStoredItem[]>;
  tabPrefs?: Record<string, { showInTabs: boolean; sortOrder: number }>;
}

export class LocalGuestError extends Error {
  status: number;
  fieldErrors?: Record<string, string>;

  constructor(status: number, message: string, fieldErrors?: Record<string, string>) {
    super(message);
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

const SAFE_DATA_IMAGE_REGEX =
  /^data:image\/(webp|jpeg|jpg|png|gif|avif);base64,[A-Za-z0-9+/=\s]+$/i;

function getStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // ignore unavailable storage
  }
  return null;
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function emptyStore(): LocalGuestStoreData {
  return {
    version: 1,
    pendingMigrationFor: null,
    collections: [],
    itemsByCollection: {},
    tabPrefs: {},
  };
}

export function isSafeLocalImageUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (SAFE_DATA_IMAGE_REGEX.test(trimmed)) {
    return trimmed.length <= 3 * 1024 * 1024;
  }
  const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  try {
    const parsed = new URL(normalized);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isLocalGuestSessionActive(): boolean {
  const storage = getStorage();
  if (!storage) return false;
  return storage.getItem(LOCAL_GUEST_ACTIVE_KEY) === '1';
}

export function setLocalGuestSessionActive(active: boolean): void {
  const storage = getStorage();
  if (!storage) return;
  if (active) {
    storage.setItem(LOCAL_GUEST_ACTIVE_KEY, '1');
  } else {
    storage.removeItem(LOCAL_GUEST_ACTIVE_KEY);
  }
}

export function readLocalGuestStore(): LocalGuestStoreData {
  const storage = getStorage();
  if (!storage) return emptyStore();
  try {
    const raw = storage.getItem(LOCAL_GUEST_DATA_KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as Partial<LocalGuestStoreData>;
    if (!parsed || typeof parsed !== 'object') return emptyStore();
    return {
      version: 1,
      pendingMigrationFor: parsed.pendingMigrationFor ?? null,
      collections: Array.isArray(parsed.collections) ? parsed.collections : [],
      itemsByCollection:
        parsed.itemsByCollection && typeof parsed.itemsByCollection === 'object'
          ? parsed.itemsByCollection
          : {},
      tabPrefs:
        parsed.tabPrefs && typeof parsed.tabPrefs === 'object' && !Array.isArray(parsed.tabPrefs)
          ? parsed.tabPrefs
          : {},
    };
  } catch {
    return emptyStore();
  }
}

export function writeLocalGuestStore(data: LocalGuestStoreData): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(LOCAL_GUEST_DATA_KEY, JSON.stringify(data));
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED') {
      throw new LocalGuestError(
        413,
        'Browser local storage is full. Try removing large photos or create an account to sync to the server.'
      );
    }
    throw new LocalGuestError(500, 'Failed to save changes to browser local storage.');
  }
}

export function getLocalGuestCounts(): { collections: number; items: number } {
  const store = readLocalGuestStore();
  const collections = store.collections.length;
  let items = 0;
  for (const col of store.collections) {
    items += (store.itemsByCollection[col.id] || []).length;
  }
  return { collections, items };
}

export function hasLocalGuestData(): boolean {
  return getLocalGuestCounts().collections > 0;
}

export function markPendingMigrationFor(identity: { email?: string; username?: string }): void {
  const store = readLocalGuestStore();
  if (store.collections.length === 0) return;
  store.pendingMigrationFor = {
    email: identity.email?.trim().toLowerCase() || undefined,
    username: identity.username?.trim().toLowerCase() || undefined,
    createdAt: new Date().toISOString(),
  };
  writeLocalGuestStore(store);
}

export function matchesPendingMigration(principal: {
  email?: string;
  username?: string;
}): boolean {
  const store = readLocalGuestStore();
  if (store.collections.length === 0 || !store.pendingMigrationFor) return false;
  const targetEmail = store.pendingMigrationFor.email?.toLowerCase();
  const targetUsername = store.pendingMigrationFor.username?.toLowerCase();
  const userEmail = principal.email?.trim().toLowerCase();
  const userUsername = principal.username?.trim().toLowerCase();
  return Boolean(
    (targetEmail && userEmail && targetEmail === userEmail) ||
      (targetUsername && userUsername && targetUsername === userUsername)
  );
}

export function clearLocalGuestData(): void {
  const storage = getStorage();
  if (!storage) return;
  storage.removeItem(LOCAL_GUEST_DATA_KEY);
}

export function removeMigratedLocalCollection(collectionId: string): void {
  const store = readLocalGuestStore();
  store.collections = store.collections.filter((c) => c.id !== collectionId);
  delete store.itemsByCollection[collectionId];
  if (store.tabPrefs) {
    delete store.tabPrefs[collectionId];
  }
  if (store.collections.length === 0) {
    clearLocalGuestData();
    return;
  }
  writeLocalGuestStore(store);
}

function hydrateLocalMemberStatuses(
  collection: LocalStoredCollection,
  item: LocalStoredItem
): MemberStatusEntry[] {
  if (!collection.statusTrackingEnabled || collection.statusLabels.length === 0) {
    return [];
  }
  const defaultLabel =
    collection.statusLabels.find((l) => l.isDefault) || collection.statusLabels[0] || null;
  const resolvedLabel =
    (item.status?.statusLabelId
      ? collection.statusLabels.find((l) => l.id === item.status?.statusLabelId)
      : undefined) || defaultLabel;

  return [
    {
      userId: LOCAL_GUEST_USER_ID,
      username: 'local-guest',
      displayName: 'You',
      statusLabelId: resolvedLabel?.id ?? null,
      statusLabel: resolvedLabel?.label ?? null,
      statusColor: (resolvedLabel?.color || 'stone') as StatusColor,
      tracksCompletionDate: Boolean(resolvedLabel?.tracksCompletionDate),
      completedAt: resolvedLabel?.tracksCompletionDate ? item.status?.completedAt ?? null : null,
      updatedAt: item.status?.updatedAt ?? null,
    },
  ];
}

function toCollectionSummary(
  col: LocalStoredCollection,
  itemCount: number,
  pref?: { showInTabs: boolean; sortOrder: number }
): CollectionSummary {
  return {
    id: col.id,
    name: col.name,
    description: col.description,
    icon: col.icon,
    accentColor: col.accentColor,
    ownerUserId: LOCAL_GUEST_USER_ID,
    ownerDisplayName: 'Local Guest',
    familyId: null,
    familyName: null,
    statusTrackingEnabled: col.statusTrackingEnabled,
    statusTrackerName: col.statusTrackerName,
    itemCount,
    fieldCount: col.fields.length,
    canEdit: true,
    showInTabs: pref ? Boolean(pref.showInTabs) : true,
    tabSortOrder:
      pref && typeof pref.sortOrder === 'number' && Number.isFinite(pref.sortOrder)
        ? pref.sortOrder
        : null,
    createdAt: col.createdAt,
    updatedAt: col.updatedAt,
  };
}

function toCollectionDetail(
  col: LocalStoredCollection,
  itemCount: number
): CollectionDetail {
  return {
    id: col.id,
    name: col.name,
    description: col.description,
    icon: col.icon,
    accentColor: col.accentColor,
    ownerUserId: LOCAL_GUEST_USER_ID,
    ownerDisplayName: 'Local Guest',
    familyId: null,
    familyName: null,
    statusTrackingEnabled: col.statusTrackingEnabled,
    statusTrackerName: col.statusTrackerName,
    itemCount,
    fields: col.fields,
    statusLabels: col.statusLabels,
    trackedMembers: col.statusTrackingEnabled
      ? [{ id: LOCAL_GUEST_USER_ID, username: 'local-guest', displayName: 'You' }]
      : [],
    canEdit: true,
    createdAt: col.createdAt,
    updatedAt: col.updatedAt,
  };
}

function toCollectionItem(
  col: LocalStoredCollection,
  item: LocalStoredItem
): CollectionItem {
  return {
    id: item.id,
    collectionId: item.collectionId,
    data: item.data,
    memberStatuses: hydrateLocalMemberStatuses(col, item),
    createdBy: LOCAL_GUEST_USER_ID,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

function normalizeCollectionPayload(body: Record<string, unknown>, existing?: LocalStoredCollection): {
  name: string;
  description: string;
  icon: string;
  accentColor: string;
  statusTrackingEnabled: boolean;
  statusTrackerName: string;
  fields: Array<CollectionField & { id: string }>;
  statusLabels: Array<StatusLabel & { id: string }>;
} {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 100) {
    throw new LocalGuestError(400, 'Collection name is required (max 100 characters).');
  }
  const description = typeof body.description === 'string' ? body.description.trim().slice(0, 500) : '';
  const icon = typeof body.icon === 'string' && body.icon.trim() ? body.icon.trim() : 'layers';
  const accentColor =
    typeof body.accentColor === 'string' && body.accentColor.trim()
      ? body.accentColor.trim()
      : 'amber';
  const statusTrackingEnabled = Boolean(body.statusTrackingEnabled);
  const statusTrackerName =
    typeof body.statusTrackerName === 'string' && body.statusTrackerName.trim()
      ? body.statusTrackerName.trim().slice(0, 60)
      : 'Status';

  const rawFields = Array.isArray(body.fields) ? body.fields : [];
  if (rawFields.length === 0) {
    throw new LocalGuestError(400, 'Please include at least one field.');
  }

  const seenKeys = new Set<string>();
  const existingFieldsByKey = new Map(
    (existing?.fields || []).map((f) => [f.fieldKey, f])
  );

  const fields: Array<CollectionField & { id: string }> = rawFields.map((raw, idx) => {
    const f = raw as Partial<CollectionField>;
    const fieldKey = typeof f.fieldKey === 'string' ? f.fieldKey.trim() : '';
    if (!fieldKey || seenKeys.has(fieldKey)) {
      throw new LocalGuestError(400, `Invalid or duplicate field key: ${fieldKey}`);
    }
    seenKeys.add(fieldKey);

    return {
      id:
        (typeof f.id === 'string' && f.id) ||
        existingFieldsByKey.get(fieldKey)?.id ||
        generateId(),
      fieldKey,
      catalogKey: f.catalogKey ?? null,
      label: (typeof f.label === 'string' && f.label.trim()) || fieldKey,
      fieldType: (f.fieldType || 'text') as CollectionField['fieldType'],
      options: Array.isArray(f.options)
        ? f.options.map((o) => String(o).trim()).filter(Boolean)
        : [],
      isRequired: Boolean(f.isRequired),
      hiddenFromGuests: Boolean(f.hiddenFromGuests),
      showOnCard: f.showOnCard !== false,
      isFilterable: Boolean(f.isFilterable),
      sortOrder: typeof f.sortOrder === 'number' ? f.sortOrder : idx,
    };
  });

  const rawLabels = Array.isArray(body.statusLabels) ? body.statusLabels : [];
  const statusLabels: Array<StatusLabel & { id: string }> = statusTrackingEnabled
    ? (rawLabels.length > 0
        ? rawLabels
        : [
            {
              label: 'Not Started',
              color: 'stone',
              isDefault: true,
              tracksCompletionDate: false,
              sortOrder: 0,
            },
          ]
      ).map((raw, idx) => {
        const l = raw as Partial<StatusLabel>;
        return {
          id: (typeof l.id === 'string' && l.id) || generateId(),
          label: (typeof l.label === 'string' && l.label.trim()) || 'Status',
          color: (l.color || 'stone') as StatusColor,
          isDefault: Boolean(l.isDefault),
          tracksCompletionDate: Boolean(l.tracksCompletionDate),
          sortOrder: typeof l.sortOrder === 'number' ? l.sortOrder : idx,
        };
      })
    : [];

  if (statusLabels.length > 0 && !statusLabels.some((l) => l.isDefault)) {
    statusLabels[0].isDefault = true;
  }

  return {
    name,
    description,
    icon,
    accentColor,
    statusTrackingEnabled,
    statusTrackerName,
    fields,
    statusLabels,
  };
}

export function listLocalCollectionSummaries(): CollectionSummary[] {
  const store = readLocalGuestStore();
  const tabPrefs = store.tabPrefs || {};
  return store.collections.map((col) =>
    toCollectionSummary(col, (store.itemsByCollection[col.id] || []).length, tabPrefs[col.id])
  );
}

export function saveLocalTabPreferences(rawTabs: unknown): { tabs: TabPreferenceInput[] } {
  if (!Array.isArray(rawTabs)) {
    throw new LocalGuestError(400, 'tabs must be an array.');
  }
  if (rawTabs.length > 200) {
    throw new LocalGuestError(400, 'At most 200 tab preferences may be submitted at once.');
  }

  const seenIds = new Set<string>();
  const normalized: TabPreferenceInput[] = [];

  for (let i = 0; i < rawTabs.length; i++) {
    const entry = rawTabs[i];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new LocalGuestError(400, `Invalid tab preference at position ${i + 1}.`);
    }
    const obj = entry as Record<string, unknown>;
    const collectionId = typeof obj.collectionId === 'string' ? obj.collectionId.trim() : '';
    if (!collectionId) {
      throw new LocalGuestError(400, `Invalid collectionId at position ${i + 1}.`);
    }
    if (seenIds.has(collectionId)) {
      throw new LocalGuestError(400, `Duplicate collectionId "${collectionId}" in tabs.`);
    }
    seenIds.add(collectionId);

    if (typeof obj.showInTabs !== 'boolean') {
      throw new LocalGuestError(400, `showInTabs must be a boolean at position ${i + 1}.`);
    }

    let sortOrder: number;
    if (obj.sortOrder === undefined) {
      sortOrder = i;
    } else if (
      typeof obj.sortOrder === 'number' &&
      Number.isInteger(obj.sortOrder) &&
      obj.sortOrder >= 0 &&
      obj.sortOrder <= 100000
    ) {
      sortOrder = obj.sortOrder;
    } else {
      throw new LocalGuestError(
        400,
        `sortOrder must be an integer between 0 and 100000 at position ${i + 1}.`
      );
    }

    normalized.push({
      collectionId,
      showInTabs: obj.showInTabs,
      sortOrder,
    });
  }

  const store = readLocalGuestStore();
  const validIds = new Set(store.collections.map((c) => c.id));
  for (const tab of normalized) {
    if (!validIds.has(tab.collectionId)) {
      throw new LocalGuestError(
        403,
        'You do not have access to one or more specified collections.'
      );
    }
  }

  const existingTabPrefs = store.tabPrefs || {};
  const nextTabPrefs: Record<string, { showInTabs: boolean; sortOrder: number }> = {};
  for (const colId of validIds) {
    if (existingTabPrefs[colId]) {
      nextTabPrefs[colId] = existingTabPrefs[colId];
    }
  }
  for (const tab of normalized) {
    nextTabPrefs[tab.collectionId] = {
      showInTabs: tab.showInTabs,
      sortOrder: tab.sortOrder,
    };
  }

  store.tabPrefs = nextTabPrefs;
  writeLocalGuestStore(store);

  const sortedTabs = [...normalized].sort((a, b) => a.sortOrder - b.sortOrder);
  return { tabs: sortedTabs };
}

export function getLocalCollectionDetail(collectionId: string): CollectionDetail {
  const store = readLocalGuestStore();
  const col = store.collections.find((c) => c.id === collectionId);
  if (!col) {
    throw new LocalGuestError(404, 'Collection not found.');
  }
  return toCollectionDetail(col, (store.itemsByCollection[col.id] || []).length);
}

export function createLocalCollection(body: Record<string, unknown>): CollectionDetail {
  const store = readLocalGuestStore();
  const normalized = normalizeCollectionPayload(body);
  const now = new Date().toISOString();
  const created: LocalStoredCollection = {
    id: generateId(),
    ...normalized,
    createdAt: now,
    updatedAt: now,
  };
  store.collections.push(created);
  store.itemsByCollection[created.id] = [];
  writeLocalGuestStore(store);
  return toCollectionDetail(created, 0);
}

export function updateLocalCollection(
  collectionId: string,
  body: Record<string, unknown>
): CollectionDetail {
  const store = readLocalGuestStore();
  const idx = store.collections.findIndex((c) => c.id === collectionId);
  if (idx === -1) {
    throw new LocalGuestError(404, 'Collection not found.');
  }
  const existing = store.collections[idx];
  const normalized = normalizeCollectionPayload(body, existing);
  const updated: LocalStoredCollection = {
    ...existing,
    ...normalized,
    updatedAt: new Date().toISOString(),
  };
  store.collections[idx] = updated;
  writeLocalGuestStore(store);
  return toCollectionDetail(updated, (store.itemsByCollection[updated.id] || []).length);
}

export function deleteLocalCollection(collectionId: string): { ok: true } {
  const store = readLocalGuestStore();
  const exists = store.collections.some((c) => c.id === collectionId);
  if (!exists) {
    throw new LocalGuestError(404, 'Collection not found.');
  }
  store.collections = store.collections.filter((c) => c.id !== collectionId);
  delete store.itemsByCollection[collectionId];
  if (store.tabPrefs) {
    delete store.tabPrefs[collectionId];
  }
  writeLocalGuestStore(store);
  return { ok: true };
}

function compareFieldValues(a: unknown, b: unknown, fieldType: string): number {
  const aEmpty = a === null || a === undefined || a === '';
  const bEmpty = b === null || b === undefined || b === '';
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;

  if (fieldType === 'number' || fieldType === 'currency') {
    const na = Number(a);
    const nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb)) {
      return na - nb;
    }
  }
  if (fieldType === 'boolean') {
    return Number(Boolean(a)) - Number(Boolean(b));
  }
  return String(a).localeCompare(String(b), undefined, { sensitivity: 'base', numeric: true });
}

export function queryLocalItems(
  collectionId: string,
  params: URLSearchParams
): ItemsResponse {
  const store = readLocalGuestStore();
  const col = store.collections.find((c) => c.id === collectionId);
  if (!col) {
    throw new LocalGuestError(404, 'Collection not found.');
  }

  const rawItems = store.itemsByCollection[col.id] || [];
  const allItems = rawItems.map((it) => toCollectionItem(col, it));

  // Build facets from all items
  const facets: Record<string, string[]> = {};
  for (const field of col.fields) {
    if (!field.isFilterable) continue;
    const values = new Set<string>();
    for (const item of allItems) {
      const val = item.data[field.fieldKey];
      if (val !== null && val !== undefined && String(val).trim() !== '') {
        values.add(String(val));
      }
    }
    facets[field.fieldKey] = Array.from(values).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true })
    );
  }

  const searchLower = (params.get('q') || '').trim().toLowerCase();
  const statusUserId = (params.get('statusUserId') || '').trim();
  const statusLabelId = (params.get('statusLabelId') || '').trim();

  const fieldFilters: Array<[string, string]> = [];
  params.forEach((value, key) => {
    if (key.startsWith('filter_') && value.trim()) {
      fieldFilters.push([key.slice('filter_'.length), value.trim()]);
    }
  });

  const filtered = allItems.filter((item) => {
    if (searchLower) {
      const matched = col.fields.some((field) => {
        if (field.fieldType === 'image') return false;
        const val = item.data[field.fieldKey];
        if (val === null || val === undefined) return false;
        return String(val).toLowerCase().includes(searchLower);
      });
      if (!matched) return false;
    }

    for (const [fieldKey, expected] of fieldFilters) {
      const field = col.fields.find((f) => f.fieldKey === fieldKey);
      if (!field) continue;
      const actual = item.data[fieldKey];
      if (field.fieldType === 'boolean') {
        if (String(Boolean(actual)) !== expected) return false;
      } else if (
        actual === null ||
        actual === undefined ||
        String(actual).toLowerCase() !== expected.toLowerCase()
      ) {
        return false;
      }
    }

    if (col.statusTrackingEnabled && (statusUserId || statusLabelId)) {
      const matchedStatus = item.memberStatuses.some((entry) => {
        const userOk = !statusUserId || entry.userId === statusUserId;
        const labelOk = !statusLabelId || entry.statusLabelId === statusLabelId;
        return userOk && labelOk;
      });
      if (!matchedStatus) return false;
    }

    return true;
  });

  const sortBy = (params.get('sortBy') || 'createdAt').trim();
  const sortDir = params.get('sortDir') === 'asc' ? 1 : -1;
  const sortField = col.fields.find((f) => f.fieldKey === sortBy);

  filtered.sort((a, b) => {
    if (sortBy === 'createdAt') {
      return (Date.parse(a.createdAt) - Date.parse(b.createdAt)) * sortDir;
    }
    if (sortBy === 'updatedAt') {
      return (Date.parse(a.updatedAt) - Date.parse(b.updatedAt)) * sortDir;
    }
    if (sortField) {
      return compareFieldValues(a.data[sortBy], b.data[sortBy], sortField.fieldType) * sortDir;
    }
    return 0;
  });

  const page = Math.max(1, Number(params.get('page')) || 1);
  const pageSize = Math.min(500, Math.max(1, Number(params.get('pageSize')) || 500));
  const start = (page - 1) * pageSize;
  const paged = filtered.slice(start, start + pageSize);

  const currencyFields: CurrencyFieldSummary[] = col.fields
    .filter((f) => f.fieldType === 'currency')
    .map((field) => {
      let total = 0;
      let count = 0;
      for (const item of filtered) {
        const val = item.data[field.fieldKey];
        if (typeof val === 'number' && Number.isFinite(val)) {
          total += val;
          count += 1;
        }
      }
      return {
        fieldKey: field.fieldKey,
        label: field.label,
        total: Math.round(total * 100) / 100,
        average: count > 0 ? Math.round((total / count) * 100) / 100 : 0,
        count,
      };
    });

  const statusOverview =
    col.statusTrackingEnabled && col.statusLabels.length > 0
      ? buildStatusOverview(
          allItems,
          [{ id: LOCAL_GUEST_USER_ID, username: 'local-guest', displayName: 'You' }],
          col.statusLabels
        )
      : undefined;

  return {
    items: paged,
    total: filtered.length,
    totalUnfiltered: allItems.length,
    page,
    pageSize,
    facets,
    summary: {
      totalItems: filtered.length,
      currencyFields,
    },
    ...(statusOverview ? { statusOverview } : {}),
  };
}

export function createLocalItem(
  collectionId: string,
  rawData: Record<string, unknown>
): CollectionItem {
  const store = readLocalGuestStore();
  const col = store.collections.find((c) => c.id === collectionId);
  if (!col) {
    throw new LocalGuestError(404, 'Collection not found.');
  }

  const validation = validateItemDataAgainstFields(
    rawData,
    col.fields as CollectionFieldDefinition[],
    { imageUrlValidator: isSafeLocalImageUrl }
  );
  if (!validation.valid) {
    throw new LocalGuestError(400, 'Please fix the highlighted fields.', validation.errors);
  }

  const now = new Date().toISOString();
  const newItem: LocalStoredItem = {
    id: generateId(),
    collectionId: col.id,
    data: validation.data,
    status: null,
    createdAt: now,
    updatedAt: now,
  };

  if (!store.itemsByCollection[col.id]) {
    store.itemsByCollection[col.id] = [];
  }
  store.itemsByCollection[col.id].unshift(newItem);
  writeLocalGuestStore(store);

  return toCollectionItem(col, newItem);
}

export function updateLocalItem(
  collectionId: string,
  itemId: string,
  rawData: Record<string, unknown>
): CollectionItem {
  const store = readLocalGuestStore();
  const col = store.collections.find((c) => c.id === collectionId);
  if (!col) {
    throw new LocalGuestError(404, 'Collection not found.');
  }
  const list = store.itemsByCollection[col.id] || [];
  const idx = list.findIndex((it) => it.id === itemId);
  if (idx === -1) {
    throw new LocalGuestError(404, 'Item not found.');
  }

  const validation = validateItemDataAgainstFields(
    rawData,
    col.fields as CollectionFieldDefinition[],
    { imageUrlValidator: isSafeLocalImageUrl }
  );
  if (!validation.valid) {
    throw new LocalGuestError(400, 'Please fix the highlighted fields.', validation.errors);
  }

  const updated: LocalStoredItem = {
    ...list[idx],
    data: validation.data,
    updatedAt: new Date().toISOString(),
  };
  list[idx] = updated;
  store.itemsByCollection[col.id] = list;
  writeLocalGuestStore(store);

  return toCollectionItem(col, updated);
}

export function deleteLocalItem(collectionId: string, itemId: string): { ok: true } {
  const store = readLocalGuestStore();
  const list = store.itemsByCollection[collectionId] || [];
  const next = list.filter((it) => it.id !== itemId);
  if (next.length === list.length) {
    throw new LocalGuestError(404, 'Item not found.');
  }
  store.itemsByCollection[collectionId] = next;
  writeLocalGuestStore(store);
  return { ok: true };
}

export function updateLocalItemStatus(
  collectionId: string,
  itemId: string,
  body: Record<string, unknown>
): { memberStatuses: MemberStatusEntry[] } {
  const store = readLocalGuestStore();
  const col = store.collections.find((c) => c.id === collectionId);
  if (!col) {
    throw new LocalGuestError(404, 'Collection not found.');
  }
  const list = store.itemsByCollection[col.id] || [];
  const idx = list.findIndex((it) => it.id === itemId);
  if (idx === -1) {
    throw new LocalGuestError(404, 'Item not found.');
  }

  const statusLabelId = typeof body.statusLabelId === 'string' ? body.statusLabelId : null;
  const label = col.statusLabels.find((l) => l.id === statusLabelId);
  if (!label) {
    throw new LocalGuestError(400, 'Invalid status label.');
  }

  const completedAt =
    label.tracksCompletionDate && typeof body.completedAt === 'string' && body.completedAt.trim()
      ? body.completedAt.trim().slice(0, 10)
      : null;

  list[idx] = {
    ...list[idx],
    status: {
      statusLabelId: label.id,
      completedAt,
      updatedAt: new Date().toISOString(),
    },
    updatedAt: new Date().toISOString(),
  };
  store.itemsByCollection[col.id] = list;
  writeLocalGuestStore(store);

  return {
    memberStatuses: hydrateLocalMemberStatuses(col, list[idx]),
  };
}

export function storeLocalUploadedImage(dataUrl: unknown): { url: string } {
  if (typeof dataUrl !== 'string' || !isSafeLocalImageUrl(dataUrl) || !dataUrl.trim().startsWith('data:image/')) {
    throw new LocalGuestError(400, 'Unsupported image format. Please choose a JPEG, PNG, WebP, GIF, or AVIF image.');
  }
  return { url: dataUrl.trim() };
}

function escapeCsvCellSafe(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildLocalCollectionCsv(collectionId: string): { filename: string; csv: string } {
  const store = readLocalGuestStore();
  const col = store.collections.find((c) => c.id === collectionId);
  if (!col) {
    throw new LocalGuestError(404, 'Collection not found.');
  }
  const items = (store.itemsByCollection[col.id] || []).map((it) => toCollectionItem(col, it));

  const headers = col.fields.map((f) => f.label);
  if (col.statusTrackingEnabled) {
    headers.push(`${col.statusTrackerName} (You)`);
  }

  const rows: string[] = [headers.map(escapeCsvCellSafe).join(',')];
  for (const item of items) {
    const cells: unknown[] = col.fields.map((f) => {
      const val = item.data[f.fieldKey];
      if (f.fieldType === 'boolean') {
        return val === true ? 'Yes' : val === false ? 'No' : '';
      }
      return val ?? '';
    });
    if (col.statusTrackingEnabled) {
      const entry = item.memberStatuses[0];
      cells.push(entry?.statusLabel || '');
    }
    rows.push(cells.map(escapeCsvCellSafe).join(','));
  }

  const safeName = col.name.replace(/[^a-zA-Z0-9._ -]/g, '').trim() || 'collection';
  return {
    filename: `${safeName}.csv`,
    csv: rows.join('\r\n'),
  };
}

/**
 * Intercepts standard REST API paths when Local Guest Mode is active so the entire
 * SPA operates strictly on browser localStorage without touching the database.
 */
export async function handleLocalGuestRequest<T>(
  rawPath: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const parsedUrl = new URL(rawPath, 'http://local.guest');
  const pathname = parsedUrl.pathname;
  const body = (options.body && typeof options.body === 'object'
    ? options.body
    : {}) as Record<string, unknown>;

  if (pathname === '/api/collections' && method === 'GET') {
    return { collections: listLocalCollectionSummaries() } as T;
  }
  if (pathname === '/api/collections' && method === 'POST') {
    return { collection: createLocalCollection(body) } as T;
  }
  if (pathname === '/api/preferences/tabs' && method === 'PUT') {
    return saveLocalTabPreferences(body.tabs) as T;
  }

  const colMatch = pathname.match(/^\/api\/collections\/([^/]+)$/);
  if (colMatch) {
    const collectionId = decodeURIComponent(colMatch[1]);
    if (method === 'GET') {
      return { collection: getLocalCollectionDetail(collectionId) } as T;
    }
    if (method === 'PUT') {
      return { collection: updateLocalCollection(collectionId, body) } as T;
    }
    if (method === 'DELETE') {
      return deleteLocalCollection(collectionId) as T;
    }
  }

  const itemsMatch = pathname.match(/^\/api\/collections\/([^/]+)\/items$/);
  if (itemsMatch) {
    const collectionId = decodeURIComponent(itemsMatch[1]);
    if (method === 'GET') {
      return queryLocalItems(collectionId, parsedUrl.searchParams) as T;
    }
    if (method === 'POST') {
      const itemData = (body.data && typeof body.data === 'object' ? body.data : {}) as Record<
        string,
        unknown
      >;
      return { item: createLocalItem(collectionId, itemData) } as T;
    }
  }

  const itemMatch = pathname.match(/^\/api\/collections\/([^/]+)\/items\/([^/]+)$/);
  if (itemMatch) {
    const collectionId = decodeURIComponent(itemMatch[1]);
    const itemId = decodeURIComponent(itemMatch[2]);
    if (method === 'PUT') {
      const itemData = (body.data && typeof body.data === 'object' ? body.data : {}) as Record<
        string,
        unknown
      >;
      return { item: updateLocalItem(collectionId, itemId, itemData) } as T;
    }
    if (method === 'DELETE') {
      return deleteLocalItem(collectionId, itemId) as T;
    }
  }

  const statusMatch = pathname.match(/^\/api\/collections\/([^/]+)\/items\/([^/]+)\/status$/);
  if (statusMatch && method === 'PATCH') {
    const collectionId = decodeURIComponent(statusMatch[1]);
    const itemId = decodeURIComponent(statusMatch[2]);
    return updateLocalItemStatus(collectionId, itemId, body) as T;
  }

  const uploadMatch = pathname.match(/^\/api\/uploads\/([^/]+)$/);
  if (uploadMatch && method === 'POST') {
    return storeLocalUploadedImage(body.dataUrl) as T;
  }

  throw new LocalGuestError(400, 'This feature requires a registered account.');
}
