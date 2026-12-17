import type { Express, Request, Response } from 'express';
import {
  cacheExternalCoverWithBudget,
  deleteCachedCoverByUrl,
  enqueueExternalCoverCache,
  getExistingCachedCoverUrl,
} from '../lib/coverCache';
import { query } from '../lib/db';
import {
  sanitizeItemForGuest,
  validateItemDataAgainstFields,
  type StatusColor,
} from '../lib/fieldCatalog';
import { escapeCsvCell, isSafeCoverUrl, isUuid, normalizeExternalCoverUrl } from '../lib/security';
import { buildStatusOverview } from '../lib/statusProgress';
import { deleteLocalUploadByUrl, parseLocalUploadUrl } from '../lib/uploads';
import type { CollectionStatusOverview } from '../types';
import { requireAuth, requireUser, type UserPrincipal } from './auth';
import {
  HttpError,
  assertCanModifyCollection,
  assertCanReadCollection,
  getTrackedMembersForCollection,
  loadCollectionFields,
  loadCollectionStatusLabels,
  type CollectionFieldDto,
  type StatusLabelDto,
  type TrackedMemberDto,
} from './collections';

interface ItemRow {
  id: string;
  collection_id: string;
  data: Record<string, unknown>;
  created_by: string;
  created_at: Date;
  updated_at: Date;
}

interface ItemMemberStatusRow {
  item_id: string;
  user_id: string;
  status_label_id: string | null;
  completed_at: Date | string | null;
  updated_at: Date;
}

export interface MemberStatusEntryDto {
  userId: string;
  username: string;
  displayName: string;
  statusLabelId: string | null;
  statusLabel: string | null;
  statusColor: StatusColor;
  tracksCompletionDate: boolean;
  completedAt: string | null;
  updatedAt: string | null;
}

export interface CollectionItemDto {
  id: string;
  collectionId: string;
  data: Record<string, unknown>;
  localImages?: Record<string, string>;
  memberStatuses: MemberStatusEntryDto[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

function formatDateOnly(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  const str = String(val);
  return str.length >= 10 ? str.slice(0, 10) : null;
}

function hydrateMemberStatuses(
  itemId: string,
  trackedMembers: TrackedMemberDto[],
  statusLabels: StatusLabelDto[],
  statusMap: Map<string, ItemMemberStatusRow>
): MemberStatusEntryDto[] {
  if (trackedMembers.length === 0) return [];
  const labelById = new Map(statusLabels.map((l) => [l.id, l]));
  const defaultLabel = statusLabels.find((l) => l.isDefault) || statusLabels[0] || null;

  return trackedMembers.map((member) => {
    const row = statusMap.get(`${itemId}:${member.id}`);
    const resolvedLabel =
      (row?.status_label_id ? labelById.get(row.status_label_id) : undefined) || defaultLabel;

    return {
      userId: member.id,
      username: member.username,
      displayName: member.displayName,
      statusLabelId: resolvedLabel?.id ?? null,
      statusLabel: resolvedLabel?.label ?? null,
      statusColor: resolvedLabel?.color ?? 'stone',
      tracksCompletionDate: Boolean(resolvedLabel?.tracksCompletionDate),
      completedAt: resolvedLabel?.tracksCompletionDate ? formatDateOnly(row?.completed_at) : null,
      updatedAt: row?.updated_at ? row.updated_at.toISOString() : null,
    };
  });
}

function collectLocalUploadUrls(
  data: Record<string, unknown> | null | undefined,
  fields: CollectionFieldDto[]
): Set<string> {
  const urls = new Set<string>();
  if (!data) return urls;
  const imageKeys = new Set(fields.filter((f) => f.fieldType === 'image').map((f) => f.fieldKey));
  for (const [k, v] of Object.entries(data)) {
    if ((imageKeys.size === 0 || imageKeys.has(k)) && typeof v === 'string' && parseLocalUploadUrl(v)) {
      urls.add(v.trim());
    }
  }
  return urls;
}

function collectExternalImageUrls(
  data: Record<string, unknown> | null | undefined,
  fields: CollectionFieldDto[]
): Set<string> {
  const urls = new Set<string>();
  if (!data) return urls;
  const imageKeys = new Set(fields.filter((f) => f.fieldType === 'image').map((f) => f.fieldKey));
  for (const [k, v] of Object.entries(data)) {
    if (imageKeys.size === 0 || imageKeys.has(k)) {
      const normalized = normalizeExternalCoverUrl(v);
      if (normalized) {
        urls.add(normalized);
      }
    }
  }
  return urls;
}

/**
 * Resolve locally cached cover paths for visible image fields on an item.
 * Only inspects `visibleFields` so Guests never trigger caching or receive metadata for hidden fields.
 */
async function resolveItemLocalImages(
  collectionId: string,
  data: Record<string, unknown>,
  visibleFields: CollectionFieldDto[],
  mode: 'background' | 'eager'
): Promise<Record<string, string>> {
  const localImages: Record<string, string> = {};
  const imageFields = visibleFields.filter((f) => f.fieldType === 'image');
  if (imageFields.length === 0) return localImages;

  await Promise.all(
    imageFields.map(async (field) => {
      const normalized = normalizeExternalCoverUrl(data[field.fieldKey]);
      if (!normalized) return;

      if (mode === 'eager') {
        const cachedUrl = await cacheExternalCoverWithBudget(collectionId, normalized, 4_000);
        if (cachedUrl) {
          localImages[field.fieldKey] = cachedUrl;
        }
      } else {
        const existingUrl = await getExistingCachedCoverUrl(collectionId, normalized);
        if (existingUrl) {
          localImages[field.fieldKey] = existingUrl;
        } else {
          enqueueExternalCoverCache(collectionId, normalized);
        }
      }
    })
  );

  return localImages;
}

/**
 * Delete cached external cover files that are no longer referenced by any item in the collection.
 */
async function cleanupUnreferencedCachedCovers(
  collectionId: string,
  candidateUrls: Set<string>,
  fields: CollectionFieldDto[]
): Promise<void> {
  if (candidateUrls.size === 0) return;

  const remainingRes = await query<{ data: Record<string, unknown> }>(
    'SELECT data FROM collection_items WHERE collection_id = $1',
    [collectionId]
  );

  const stillReferenced = new Set<string>();
  for (const row of remainingRes.rows) {
    for (const url of collectExternalImageUrls(row.data, fields)) {
      stillReferenced.add(url);
    }
  }

  for (const url of candidateUrls) {
    if (!stillReferenced.has(url)) {
      await deleteCachedCoverByUrl(collectionId, url);
    }
  }
}

function matchesSearchQuery(
  data: Record<string, unknown>,
  visibleFields: CollectionFieldDto[],
  queryLower: string
): boolean {
  for (const field of visibleFields) {
    if (field.fieldType === 'image') continue;
    const val = data[field.fieldKey];
    if (val === null || val === undefined) continue;
    if (String(val).toLowerCase().includes(queryLower)) {
      return true;
    }
  }
  return false;
}

function compareFieldValues(
  a: unknown,
  b: unknown,
  fieldType: string
): number {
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

export function registerItemRoutes(app: Express): void {
  // GET /api/collections/:id/items
  app.get('/api/collections/:id/items', requireAuth, async (req: Request, res: Response) => {
    try {
      const principal = req.authPrincipal!;
      const isGuest = principal.type === 'guest';
      const collection = await assertCanReadCollection(principal, req.params.id);

      const [fields, statusLabels, trackedMembers, itemsRes] = await Promise.all([
        loadCollectionFields(collection.id),
        isGuest ? Promise.resolve([]) : loadCollectionStatusLabels(collection.id),
        isGuest ? Promise.resolve([]) : getTrackedMembersForCollection(collection),
        query<ItemRow>(
          `SELECT id, collection_id, data, created_by, created_at, updated_at
           FROM collection_items
           WHERE collection_id = $1
           ORDER BY created_at DESC`,
          [collection.id]
        ),
      ]);

      const visibleFields = isGuest ? fields.filter((f) => !f.hiddenFromGuests) : fields;
      const visibleFieldByKey = new Map(visibleFields.map((f) => [f.fieldKey, f]));

      // Load member statuses for non-guests if tracking is enabled
      const statusMap = new Map<string, ItemMemberStatusRow>();
      if (!isGuest && collection.status_tracking_enabled && itemsRes.rows.length > 0) {
        const itemIds = itemsRes.rows.map((r) => r.id);
        const statusesRes = await query<ItemMemberStatusRow>(
          `SELECT item_id, user_id, status_label_id, completed_at, updated_at
           FROM item_member_statuses
           WHERE item_id = ANY($1::uuid[])`,
          [itemIds]
        );
        for (const s of statusesRes.rows) {
          statusMap.set(`${s.item_id}:${s.user_id}`, s);
        }
      }

      // Hydrate + sanitize ALL items first so Guests never have hidden fields in memory during filter/search
      const allHydrated: CollectionItemDto[] = itemsRes.rows.map((row) => {
        const safeData = isGuest
          ? sanitizeItemForGuest(row.data, fields)
          : row.data || {};
        return {
          id: row.id,
          collectionId: row.collection_id,
          data: safeData,
          memberStatuses: isGuest
            ? []
            : hydrateMemberStatuses(row.id, trackedMembers, statusLabels, statusMap),
          createdBy: row.created_by,
          createdAt: row.created_at.toISOString(),
          updatedAt: row.updated_at.toISOString(),
        };
      });

      // Compute available facets from visible filterable fields across the whole collection
      const facets: Record<string, string[]> = {};
      for (const field of visibleFields) {
        if (!field.isFilterable) continue;
        const distinct = new Set<string>();
        for (const item of allHydrated) {
          const val = item.data[field.fieldKey];
          if (val !== null && val !== undefined && String(val).trim() !== '') {
            distinct.add(String(val).trim());
          }
        }
        facets[field.fieldKey] = Array.from(distinct).sort((a, b) =>
          a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
        );
      }

      // Parse search & filters
      const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

      // Parse dynamic filters from `filter_<fieldKey>=...` or JSON `filters` query param
      const activeFilters: Array<{ key: string; value: string }> = [];
      for (const [paramKey, paramVal] of Object.entries(req.query)) {
        if (paramKey.startsWith('filter_') && typeof paramVal === 'string' && paramVal.trim() !== '') {
          const fieldKey = paramKey.slice('filter_'.length);
          if (visibleFieldByKey.has(fieldKey)) {
            activeFilters.push({ key: fieldKey, value: paramVal.trim() });
          }
        }
      }
      if (typeof req.query.filters === 'string' && req.query.filters.trim()) {
        try {
          const parsed = JSON.parse(req.query.filters) as Record<string, unknown>;
          if (parsed && typeof parsed === 'object') {
            for (const [fieldKey, val] of Object.entries(parsed)) {
              if (visibleFieldByKey.has(fieldKey) && val !== null && val !== undefined && String(val).trim() !== '') {
                activeFilters.push({ key: fieldKey, value: String(val).trim() });
              }
            }
          }
        } catch {
          // Ignore malformed filters JSON
        }
      }

      const statusUserId =
        !isGuest && typeof req.query.statusUserId === 'string' && isUuid(req.query.statusUserId)
          ? req.query.statusUserId
          : null;
      const statusLabelId =
        !isGuest && typeof req.query.statusLabelId === 'string' && isUuid(req.query.statusLabelId)
          ? req.query.statusLabelId
          : null;

      let filtered = allHydrated.filter((item) => {
        if (q && !matchesSearchQuery(item.data, visibleFields, q)) {
          return false;
        }
        for (const f of activeFilters) {
          const field = visibleFieldByKey.get(f.key);
          if (!field) continue;
          const val = item.data[f.key];
          if (val === null || val === undefined) return false;
          if (field.fieldType === 'number' || field.fieldType === 'currency') {
            if (Number(val) !== Number(f.value)) return false;
          } else if (field.fieldType === 'boolean') {
            if (String(Boolean(val)) !== f.value.toLowerCase()) return false;
          } else {
            if (String(val).trim().toLowerCase() !== f.value.toLowerCase()) return false;
          }
        }
        if (statusLabelId) {
          if (statusUserId) {
            const entry = item.memberStatuses.find((s) => s.userId === statusUserId);
            if (!entry || entry.statusLabelId !== statusLabelId) return false;
          } else {
            const anyMatch = item.memberStatuses.some((s) => s.statusLabelId === statusLabelId);
            if (!anyMatch) return false;
          }
        }
        return true;
      });

      // Sorting
      const sortBy = typeof req.query.sortBy === 'string' ? req.query.sortBy.trim() : 'createdAt';
      const sortDir = req.query.sortDir === 'asc' ? 'asc' : 'desc';
      const multiplier = sortDir === 'asc' ? 1 : -1;

      filtered = [...filtered].sort((a, b) => {
        if (sortBy === 'createdAt') {
          return a.createdAt.localeCompare(b.createdAt) * multiplier;
        }
        if (sortBy === 'updatedAt') {
          return a.updatedAt.localeCompare(b.updatedAt) * multiplier;
        }
        const field = visibleFieldByKey.get(sortBy);
        if (field) {
          return compareFieldValues(a.data[sortBy], b.data[sortBy], field.fieldType) * multiplier;
        }
        return a.createdAt.localeCompare(b.createdAt) * multiplier;
      });

      // Summary stats for visible currency fields over filtered items
      const currencySummaries: Array<{
        fieldKey: string;
        label: string;
        total: number;
        average: number;
        count: number;
      }> = [];
      for (const field of visibleFields) {
        if (field.fieldType !== 'currency') continue;
        let total = 0;
        let count = 0;
        for (const item of filtered) {
          const val = item.data[field.fieldKey];
          if (typeof val === 'number' && Number.isFinite(val)) {
            total += val;
            count += 1;
          }
        }
        currencySummaries.push({
          fieldKey: field.fieldKey,
          label: field.label,
          total: Math.round(total * 100) / 100,
          average: count > 0 ? Math.round((total / count) * 100) / 100 : 0,
          count,
        });
      }

      // Pagination
      const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
      const pageSize = Math.min(
        500,
        Math.max(1, Number.parseInt(String(req.query.pageSize || '200'), 10) || 200)
      );
      const total = filtered.length;
      const start = (page - 1) * pageSize;
      const paginated = filtered.slice(start, start + pageSize);

      const localImagesCache = new Map<string, Promise<Record<string, string>>>();
      const getLocalImagesForItem = (item: CollectionItemDto): Promise<Record<string, string>> => {
        let promise = localImagesCache.get(item.id);
        if (!promise) {
          promise = resolveItemLocalImages(collection.id, item.data, visibleFields, 'background');
          localImagesCache.set(item.id, promise);
        }
        return promise;
      };

      const attachLocalImages = async (item: CollectionItemDto): Promise<CollectionItemDto> => {
        const localImages = await getLocalImagesForItem(item);
        return Object.keys(localImages).length > 0 ? { ...item, localImages } : item;
      };

      const itemsWithLocalImages = await Promise.all(paginated.map(attachLocalImages));

      let statusOverview: CollectionStatusOverview | undefined;
      if (
        !isGuest &&
        collection.status_tracking_enabled &&
        statusLabels.length > 0 &&
        trackedMembers.length > 0
      ) {
        const rawOverview = buildStatusOverview(allHydrated, trackedMembers, statusLabels);
        const hydratedMembers = await Promise.all(
          rawOverview.members.map(async (member) => ({
            ...member,
            inProgressItems: await Promise.all(member.inProgressItems.map(attachLocalImages)),
          }))
        );
        statusOverview = {
          ...rawOverview,
          members: hydratedMembers,
        };
      }

      res.json({
        items: itemsWithLocalImages,
        total,
        totalUnfiltered: allHydrated.length,
        page,
        pageSize,
        facets,
        summary: {
          totalItems: total,
          currencyFields: currencySummaries,
        },
        ...(statusOverview ? { statusOverview } : {}),
      });
    } catch (err) {
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error('[Items] GET list error:', err);
      res.status(500).json({ error: 'Failed to load items.' });
    }
  });

  // POST /api/collections/:id/items
  app.post('/api/collections/:id/items', requireUser, async (req: Request, res: Response) => {
    try {
      const user = req.authPrincipal as UserPrincipal;
      const collection = await assertCanModifyCollection(user, req.params.id);
      const [fields, statusLabels, trackedMembers] = await Promise.all([
        loadCollectionFields(collection.id),
        loadCollectionStatusLabels(collection.id),
        getTrackedMembersForCollection(collection),
      ]);

      const validation = validateItemDataAgainstFields(req.body?.data, fields, {
        imageUrlValidator: (url) => isSafeCoverUrl(url, { allowDataImage: false, allowLocalUploadPath: true }),
      });

      if (!validation.valid) {
        res.status(400).json({
          error: Object.values(validation.errors)[0] || 'Validation failed.',
          fieldErrors: validation.errors,
        });
        return;
      }

      const inserted = await query<ItemRow>(
        `INSERT INTO collection_items (collection_id, data, created_by)
         VALUES ($1, $2::jsonb, $3)
         RETURNING id, collection_id, data, created_by, created_at, updated_at`,
        [collection.id, JSON.stringify(validation.data), user.userId]
      );

      const row = inserted.rows[0];
      const localImages = await resolveItemLocalImages(collection.id, row.data, fields, 'eager');

      res.status(201).json({
        item: {
          id: row.id,
          collectionId: row.collection_id,
          data: row.data,
          ...(Object.keys(localImages).length > 0 ? { localImages } : {}),
          memberStatuses: hydrateMemberStatuses(row.id, trackedMembers, statusLabels, new Map()),
          createdBy: row.created_by,
          createdAt: row.created_at.toISOString(),
          updatedAt: row.updated_at.toISOString(),
        },
      });
    } catch (err) {
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error('[Items] POST error:', err);
      res.status(500).json({ error: 'Failed to create item.' });
    }
  });

  // PUT /api/collections/:id/items/:itemId
  app.put('/api/collections/:id/items/:itemId', requireUser, async (req: Request, res: Response) => {
    try {
      const user = req.authPrincipal as UserPrincipal;
      const { id: collectionId, itemId } = req.params;
      if (!isUuid(itemId)) {
        res.status(400).json({ error: 'Invalid item ID.' });
        return;
      }

      const collection = await assertCanModifyCollection(user, collectionId);
      const existingRes = await query<ItemRow>(
        'SELECT id, collection_id, data, created_by, created_at, updated_at FROM collection_items WHERE id = $1 AND collection_id = $2',
        [itemId, collection.id]
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        res.status(404).json({ error: 'Item not found.' });
        return;
      }

      const [fields, statusLabels, trackedMembers] = await Promise.all([
        loadCollectionFields(collection.id),
        loadCollectionStatusLabels(collection.id),
        getTrackedMembersForCollection(collection),
      ]);

      const validation = validateItemDataAgainstFields(req.body?.data, fields, {
        imageUrlValidator: (url) => isSafeCoverUrl(url, { allowDataImage: false, allowLocalUploadPath: true }),
      });

      if (!validation.valid) {
        res.status(400).json({
          error: Object.values(validation.errors)[0] || 'Validation failed.',
          fieldErrors: validation.errors,
        });
        return;
      }

      const updatedRes = await query<ItemRow>(
        `UPDATE collection_items
         SET data = $1::jsonb, updated_at = NOW()
         WHERE id = $2 AND collection_id = $3
         RETURNING id, collection_id, data, created_by, created_at, updated_at`,
        [JSON.stringify(validation.data), itemId, collection.id]
      );

      // Clean up orphaned local upload files that were replaced or removed
      const oldUploads = collectLocalUploadUrls(existing.data, fields);
      const newUploads = collectLocalUploadUrls(validation.data, fields);
      for (const oldUrl of oldUploads) {
        if (!newUploads.has(oldUrl)) {
          await deleteLocalUploadByUrl(oldUrl);
        }
      }

      // Clean up orphaned cached external covers that were replaced or removed
      const oldExternalUrls = collectExternalImageUrls(existing.data, fields);
      const newExternalUrls = collectExternalImageUrls(validation.data, fields);
      const removedExternalUrls = new Set<string>();
      for (const oldUrl of oldExternalUrls) {
        if (!newExternalUrls.has(oldUrl)) {
          removedExternalUrls.add(oldUrl);
        }
      }
      await cleanupUnreferencedCachedCovers(collection.id, removedExternalUrls, fields);

      const statusesRes = await query<ItemMemberStatusRow>(
        'SELECT item_id, user_id, status_label_id, completed_at, updated_at FROM item_member_statuses WHERE item_id = $1',
        [itemId]
      );
      const statusMap = new Map(statusesRes.rows.map((s) => [`${s.item_id}:${s.user_id}`, s]));

      const row = updatedRes.rows[0];
      const localImages = await resolveItemLocalImages(collection.id, row.data, fields, 'eager');

      res.json({
        item: {
          id: row.id,
          collectionId: row.collection_id,
          data: row.data,
          ...(Object.keys(localImages).length > 0 ? { localImages } : {}),
          memberStatuses: hydrateMemberStatuses(row.id, trackedMembers, statusLabels, statusMap),
          createdBy: row.created_by,
          createdAt: row.created_at.toISOString(),
          updatedAt: row.updated_at.toISOString(),
        },
      });
    } catch (err) {
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error('[Items] PUT error:', err);
      res.status(500).json({ error: 'Failed to update item.' });
    }
  });

  // PATCH /api/collections/:id/items/:itemId/status
  app.patch(
    '/api/collections/:id/items/:itemId/status',
    requireUser,
    async (req: Request, res: Response) => {
      try {
        const user = req.authPrincipal as UserPrincipal;
        const { id: collectionId, itemId } = req.params;
        if (!isUuid(itemId)) {
          res.status(400).json({ error: 'Invalid item ID.' });
          return;
        }

        const collection = await assertCanModifyCollection(user, collectionId);
        if (!collection.status_tracking_enabled) {
          res.status(400).json({ error: 'Status tracking is not enabled for this collection.' });
          return;
        }

        const itemExists = await query<{ id: string }>(
          'SELECT id FROM collection_items WHERE id = $1 AND collection_id = $2',
          [itemId, collection.id]
        );
        if (itemExists.rows.length === 0) {
          res.status(404).json({ error: 'Item not found.' });
          return;
        }

        const [trackedMembers, statusLabels] = await Promise.all([
          getTrackedMembersForCollection(collection),
          loadCollectionStatusLabels(collection.id),
        ]);

        const targetUserId =
          typeof req.body?.userId === 'string' && isUuid(req.body.userId)
            ? req.body.userId
            : user.userId;

        if (!trackedMembers.some((m) => m.id === targetUserId)) {
          res.status(400).json({ error: 'Target user is not tracked on this collection.' });
          return;
        }

        const statusLabelId =
          typeof req.body?.statusLabelId === 'string' && isUuid(req.body.statusLabelId)
            ? req.body.statusLabelId
            : null;

        const chosenLabel = statusLabelId
          ? statusLabels.find((l) => l.id === statusLabelId)
          : statusLabels.find((l) => l.isDefault) || statusLabels[0] || null;

        if (statusLabelId && !chosenLabel) {
          res.status(400).json({ error: 'Status label does not belong to this collection.' });
          return;
        }

        let completedAt: string | null = null;
        if (chosenLabel?.tracksCompletionDate) {
          if (req.body?.completedAt === null || req.body?.completedAt === '') {
            completedAt = null;
          } else if (typeof req.body?.completedAt === 'string') {
            const trimmed = req.body.completedAt.trim();
            if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
              res.status(400).json({ error: 'completedAt must be YYYY-MM-DD.' });
              return;
            }
            completedAt = trimmed;
          } else {
            completedAt = new Date().toISOString().slice(0, 10);
          }
        }

        await query(
          `INSERT INTO item_member_statuses (item_id, user_id, status_label_id, completed_at, updated_at)
           VALUES ($1, $2, $3, $4, NOW())
           ON CONFLICT (item_id, user_id)
           DO UPDATE SET
             status_label_id = EXCLUDED.status_label_id,
             completed_at = EXCLUDED.completed_at,
             updated_at = NOW()`,
          [itemId, targetUserId, chosenLabel?.id ?? null, completedAt]
        );

        const statusesRes = await query<ItemMemberStatusRow>(
          'SELECT item_id, user_id, status_label_id, completed_at, updated_at FROM item_member_statuses WHERE item_id = $1',
          [itemId]
        );
        const statusMap = new Map(statusesRes.rows.map((s) => [`${s.item_id}:${s.user_id}`, s]));

        res.json({
          memberStatuses: hydrateMemberStatuses(itemId, trackedMembers, statusLabels, statusMap),
        });
      } catch (err) {
        if (err instanceof HttpError) {
          res.status(err.status).json({ error: err.message });
          return;
        }
        console.error('[Items] PATCH status error:', err);
        res.status(500).json({ error: 'Failed to update status.' });
      }
    }
  );

  // DELETE /api/collections/:id/items/:itemId
  app.delete(
    '/api/collections/:id/items/:itemId',
    requireUser,
    async (req: Request, res: Response) => {
      try {
        const user = req.authPrincipal as UserPrincipal;
        const { id: collectionId, itemId } = req.params;
        if (!isUuid(itemId)) {
          res.status(400).json({ error: 'Invalid item ID.' });
          return;
        }

        const collection = await assertCanModifyCollection(user, collectionId);
        const fields = await loadCollectionFields(collection.id);

        const deleted = await query<{ data: Record<string, unknown> }>(
          'DELETE FROM collection_items WHERE id = $1 AND collection_id = $2 RETURNING data',
          [itemId, collection.id]
        );

        if (deleted.rows.length === 0) {
          res.status(404).json({ error: 'Item not found.' });
          return;
        }

        const localUrls = collectLocalUploadUrls(deleted.rows[0].data, fields);
        for (const url of localUrls) {
          await deleteLocalUploadByUrl(url);
        }

        const externalUrls = collectExternalImageUrls(deleted.rows[0].data, fields);
        await cleanupUnreferencedCachedCovers(collection.id, externalUrls, fields);

        res.json({ ok: true });
      } catch (err) {
        if (err instanceof HttpError) {
          res.status(err.status).json({ error: err.message });
          return;
        }
        console.error('[Items] DELETE error:', err);
        res.status(500).json({ error: 'Failed to delete item.' });
      }
    }
  );

  // GET /api/collections/:id/export-csv
  app.get(
    '/api/collections/:id/export-csv',
    requireUser,
    async (req: Request, res: Response) => {
      try {
        const user = req.authPrincipal as UserPrincipal;
        const collection = await assertCanModifyCollection(user, req.params.id);

        const [fields, statusLabels, trackedMembers, itemsRes] = await Promise.all([
          loadCollectionFields(collection.id),
          loadCollectionStatusLabels(collection.id),
          getTrackedMembersForCollection(collection),
          query<ItemRow>(
            'SELECT id, collection_id, data, created_by, created_at, updated_at FROM collection_items WHERE collection_id = $1 ORDER BY created_at DESC',
            [collection.id]
          ),
        ]);

        const statusMap = new Map<string, ItemMemberStatusRow>();
        if (collection.status_tracking_enabled && itemsRes.rows.length > 0) {
          const statusesRes = await query<ItemMemberStatusRow>(
            'SELECT item_id, user_id, status_label_id, completed_at, updated_at FROM item_member_statuses WHERE item_id = ANY($1::uuid[])',
            [itemsRes.rows.map((r) => r.id)]
          );
          for (const s of statusesRes.rows) {
            statusMap.set(`${s.item_id}:${s.user_id}`, s);
          }
        }

        const headers = [
          ...fields.map((f) => f.label),
          ...trackedMembers.map((m) => `${m.displayName} (${collection.status_tracker_name})`),
          'Created At',
        ];

        const lines: string[] = [headers.map(escapeCsvCell).join(',')];

        for (const item of itemsRes.rows) {
          const memberStatuses = hydrateMemberStatuses(
            item.id,
            trackedMembers,
            statusLabels,
            statusMap
          );
          const rowCells: unknown[] = [
            ...fields.map((f) => item.data?.[f.fieldKey] ?? ''),
            ...memberStatuses.map((ms) =>
              ms.completedAt ? `${ms.statusLabel || ''} (${ms.completedAt})` : ms.statusLabel || ''
            ),
            item.created_at.toISOString(),
          ];
          lines.push(rowCells.map(escapeCsvCell).join(','));
        }

        const safeFileSlug =
          collection.name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') || 'collection';

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${safeFileSlug}.csv"`);
        res.send('\uFEFF' + lines.join('\r\n'));
      } catch (err) {
        if (err instanceof HttpError) {
          res.status(err.status).json({ error: err.message });
          return;
        }
        console.error('[Items] Export CSV error:', err);
        res.status(500).json({ error: 'Failed to export CSV.' });
      }
    }
  );
}
