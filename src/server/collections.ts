import type { Express, Request, Response } from 'express';
import { query, withTransaction } from '../lib/db';
import {
  ALLOWED_FIELD_TYPES,
  ALLOWED_STATUS_COLORS,
  type CollectionFieldDefinition,
  type FieldType,
  type StatusColor,
} from '../lib/fieldCatalog';
import { isUuid } from '../lib/security';
import { deleteCollectionUploads } from '../lib/uploads';
import { requireAuth, requireUser, type AuthPrincipal, type UserPrincipal } from './auth';
import { isFamilyMember } from './families';
import type { TabPreferenceInput } from '../types';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface CollectionRow {
  id: string;
  name: string;
  description: string;
  icon: string;
  accent_color: string;
  owner_user_id: string;
  family_id: string | null;
  status_tracking_enabled: boolean;
  status_tracker_name: string;
  created_at: Date;
  updated_at: Date;
  family_name?: string | null;
  owner_display_name?: string;
}

export interface CollectionFieldDto extends CollectionFieldDefinition {
  id: string;
}

export interface StatusLabelDto {
  id: string;
  label: string;
  color: StatusColor;
  isDefault: boolean;
  tracksCompletionDate: boolean;
  sortOrder: number;
}

export interface TrackedMemberDto {
  id: string;
  username: string;
  displayName: string;
}

export interface CollectionDetailDto {
  id: string;
  name: string;
  description: string;
  icon: string;
  accentColor: string;
  ownerUserId: string;
  ownerDisplayName: string;
  familyId: string | null;
  familyName: string | null;
  statusTrackingEnabled: boolean;
  statusTrackerName: string;
  itemCount: number;
  fields: CollectionFieldDto[];
  statusLabels: StatusLabelDto[];
  trackedMembers: TrackedMemberDto[];
  canEdit: boolean;
  createdAt: string;
  updatedAt: string;
}

const ALLOWED_ICONS = new Set([
  'layers',
  'book-open',
  'disc-3',
  'dice-5',
  'film',
  'music',
  'gamepad-2',
  'wine',
  'camera',
  'watch',
  'gem',
  'palette',
  'sparkles',
  'coffee',
  'archive',
  'folder',
  'heart',
  'star',
]);

const FIELD_KEY_REGEX = /^[a-z][a-z0-9_]{0,62}$/;

export async function getCollectionRow(collectionId: string): Promise<CollectionRow | null> {
  if (!isUuid(collectionId)) return null;
  const res = await query<CollectionRow>(
    `SELECT
       c.*,
       f.name AS family_name,
       u.display_name AS owner_display_name
     FROM collections c
     LEFT JOIN families f ON f.id = c.family_id
     JOIN users u ON u.id = c.owner_user_id
     WHERE c.id = $1`,
    [collectionId]
  );
  return res.rows[0] ?? null;
}

export async function canUserAccessCollection(
  userId: string,
  collection: Pick<CollectionRow, 'owner_user_id' | 'family_id'>
): Promise<boolean> {
  if (collection.owner_user_id === userId) return true;
  if (collection.family_id) {
    return isFamilyMember(collection.family_id, userId);
  }
  return false;
}

export async function canGuestAccessCollection(
  guestId: string,
  collectionId: string
): Promise<boolean> {
  const res = await query<{ exists: boolean }>(
    `SELECT EXISTS(
       SELECT 1 FROM guest_collection_access
       WHERE guest_id = $1 AND collection_id = $2
     ) AS exists`,
    [guestId, collectionId]
  );
  return Boolean(res.rows[0]?.exists);
}

export async function assertCanReadCollection(
  principal: AuthPrincipal,
  collectionId: string
): Promise<CollectionRow> {
  if (!isUuid(collectionId)) {
    throw new HttpError(400, 'Invalid collection ID.');
  }
  const collection = await getCollectionRow(collectionId);
  if (!collection) {
    throw new HttpError(404, 'Collection not found.');
  }

  if (principal.type === 'user') {
    const ok = await canUserAccessCollection(principal.userId, collection);
    if (!ok) {
      throw new HttpError(403, 'You do not have access to this collection.');
    }
    return collection;
  }

  const guestOk = await canGuestAccessCollection(principal.guestId, collection.id);
  if (!guestOk) {
    throw new HttpError(403, 'Guest account does not have access to this collection.');
  }
  return collection;
}

export async function assertCanModifyCollection(
  principal: AuthPrincipal,
  collectionId: string
): Promise<CollectionRow> {
  if (principal.type !== 'user') {
    throw new HttpError(403, 'Guest accounts have read-only access.');
  }
  return assertCanReadCollection(principal, collectionId);
}

export async function loadCollectionFields(collectionId: string): Promise<CollectionFieldDto[]> {
  const res = await query<{
    id: string;
    field_key: string;
    catalog_key: string | null;
    label: string;
    field_type: FieldType;
    options: unknown;
    is_required: boolean;
    hidden_from_guests: boolean;
    show_on_card: boolean;
    is_filterable: boolean;
    sort_order: number;
  }>(
    `SELECT id, field_key, catalog_key, label, field_type, options,
            is_required, hidden_from_guests, show_on_card, is_filterable, sort_order
     FROM collection_fields
     WHERE collection_id = $1
     ORDER BY sort_order ASC, created_at ASC`,
    [collectionId]
  );

  return res.rows.map((r) => ({
    id: r.id,
    fieldKey: r.field_key,
    catalogKey: r.catalog_key,
    label: r.label,
    fieldType: r.field_type,
    options: Array.isArray(r.options) ? r.options.map((v) => String(v)) : [],
    isRequired: r.is_required,
    hiddenFromGuests: r.hidden_from_guests,
    showOnCard: r.show_on_card,
    isFilterable: r.is_filterable,
    sortOrder: r.sort_order,
  }));
}

export async function loadCollectionStatusLabels(collectionId: string): Promise<StatusLabelDto[]> {
  const res = await query<{
    id: string;
    label: string;
    color: StatusColor;
    is_default: boolean;
    tracks_completion_date: boolean;
    sort_order: number;
  }>(
    `SELECT id, label, color, is_default, tracks_completion_date, sort_order
     FROM collection_status_labels
     WHERE collection_id = $1
     ORDER BY sort_order ASC, created_at ASC`,
    [collectionId]
  );

  return res.rows.map((r) => ({
    id: r.id,
    label: r.label,
    color: r.color,
    isDefault: r.is_default,
    tracksCompletionDate: r.tracks_completion_date,
    sortOrder: r.sort_order,
  }));
}

/**
 * Resolves all users who receive a per-person status tracker on this collection.
 * Automatically scales whenever a new Nth member joins the family via invite code.
 */
export async function getTrackedMembersForCollection(
  collection: Pick<CollectionRow, 'owner_user_id' | 'family_id' | 'status_tracking_enabled'>
): Promise<TrackedMemberDto[]> {
  if (!collection.status_tracking_enabled) return [];

  if (collection.family_id) {
    const res = await query<{ id: string; username: string; display_name: string }>(
      `SELECT u.id, u.username, u.display_name
       FROM family_members fm
       JOIN users u ON u.id = fm.user_id
       WHERE fm.family_id = $1
       ORDER BY fm.joined_at ASC`,
      [collection.family_id]
    );
    return res.rows.map((r) => ({
      id: r.id,
      username: r.username,
      displayName: r.display_name,
    }));
  }

  const ownerRes = await query<{ id: string; username: string; display_name: string }>(
    'SELECT id, username, display_name FROM users WHERE id = $1',
    [collection.owner_user_id]
  );
  return ownerRes.rows.map((r) => ({
    id: r.id,
    username: r.username,
    displayName: r.display_name,
  }));
}

interface NormalizedFieldInput {
  id?: string;
  fieldKey: string;
  catalogKey: string | null;
  label: string;
  fieldType: FieldType;
  options: string[];
  isRequired: boolean;
  hiddenFromGuests: boolean;
  showOnCard: boolean;
  isFilterable: boolean;
  sortOrder: number;
}

interface NormalizedStatusLabelInput {
  id?: string;
  label: string;
  color: StatusColor;
  isDefault: boolean;
  tracksCompletionDate: boolean;
  sortOrder: number;
}

function normalizeFieldsInput(rawFields: unknown): NormalizedFieldInput[] {
  if (!Array.isArray(rawFields) || rawFields.length === 0) {
    throw new HttpError(400, 'A collection must define at least one field.');
  }
  if (rawFields.length > 60) {
    throw new HttpError(400, 'A collection may have at most 60 fields.');
  }

  const seenKeys = new Set<string>();
  const normalized: NormalizedFieldInput[] = [];

  for (let i = 0; i < rawFields.length; i++) {
    const raw = rawFields[i] as Record<string, unknown>;
    if (!raw || typeof raw !== 'object') {
      throw new HttpError(400, `Invalid field definition at position ${i + 1}.`);
    }

    const fieldKey =
      typeof raw.fieldKey === 'string' ? raw.fieldKey.trim().toLowerCase() : '';
    const label = typeof raw.label === 'string' ? raw.label.trim() : '';
    const fieldType = typeof raw.fieldType === 'string' ? raw.fieldType.trim() : '';

    if (!FIELD_KEY_REGEX.test(fieldKey)) {
      throw new HttpError(
        400,
        `Invalid fieldKey "${fieldKey}". Use lowercase letters, numbers, and underscores starting with a letter.`
      );
    }
    if (seenKeys.has(fieldKey)) {
      throw new HttpError(400, `Duplicate fieldKey "${fieldKey}" in collection schema.`);
    }
    seenKeys.add(fieldKey);

    if (!label || label.length > 80) {
      throw new HttpError(400, `Field "${fieldKey}" must have a label (1–80 characters).`);
    }
    if (!ALLOWED_FIELD_TYPES.includes(fieldType as FieldType)) {
      throw new HttpError(400, `Invalid fieldType "${fieldType}" for field "${label}".`);
    }

    const rawOptions = Array.isArray(raw.options) ? raw.options : [];
    const options =
      fieldType === 'select'
        ? Array.from(
            new Set(
              rawOptions
                .map((opt) => String(opt).trim())
                .filter((opt) => opt.length > 0 && opt.length <= 80)
            )
          ).slice(0, 50)
        : [];

    const id = typeof raw.id === 'string' && isUuid(raw.id) ? raw.id : undefined;
    const catalogKey =
      typeof raw.catalogKey === 'string' && raw.catalogKey.trim()
        ? raw.catalogKey.trim().toLowerCase()
        : null;

    normalized.push({
      id,
      fieldKey,
      catalogKey,
      label,
      fieldType: fieldType as FieldType,
      options,
      isRequired: Boolean(raw.isRequired),
      hiddenFromGuests: Boolean(raw.hiddenFromGuests),
      showOnCard: raw.showOnCard === undefined ? true : Boolean(raw.showOnCard),
      isFilterable: Boolean(raw.isFilterable),
      sortOrder: i,
    });
  }

  return normalized;
}

function normalizeStatusLabelsInput(
  rawLabels: unknown,
  trackingEnabled: boolean
): NormalizedStatusLabelInput[] {
  if (!Array.isArray(rawLabels) || rawLabels.length === 0) {
    if (trackingEnabled) {
      throw new HttpError(
        400,
        'When status tracking is enabled, please provide at least one status label.'
      );
    }
    return [];
  }

  if (rawLabels.length > 20) {
    throw new HttpError(400, 'A collection may have at most 20 status labels.');
  }

  const normalized: NormalizedStatusLabelInput[] = [];
  for (let i = 0; i < rawLabels.length; i++) {
    const raw = rawLabels[i] as Record<string, unknown>;
    if (!raw || typeof raw !== 'object') {
      throw new HttpError(400, `Invalid status label at position ${i + 1}.`);
    }
    const label = typeof raw.label === 'string' ? raw.label.trim() : '';
    if (!label || label.length > 50) {
      throw new HttpError(400, 'Each status label must be 1–50 characters.');
    }
    const rawColor = typeof raw.color === 'string' ? raw.color.trim().toLowerCase() : 'stone';
    const color: StatusColor = ALLOWED_STATUS_COLORS.includes(rawColor as StatusColor)
      ? (rawColor as StatusColor)
      : 'stone';

    const id = typeof raw.id === 'string' && isUuid(raw.id) ? raw.id : undefined;

    normalized.push({
      id,
      label,
      color,
      isDefault: Boolean(raw.isDefault),
      tracksCompletionDate: Boolean(raw.tracksCompletionDate),
      sortOrder: i,
    });
  }

  // Ensure exactly one default label if labels exist
  const firstDefaultIdx = normalized.findIndex((l) => l.isDefault);
  const chosenDefaultIdx = firstDefaultIdx >= 0 ? firstDefaultIdx : 0;
  for (let i = 0; i < normalized.length; i++) {
    normalized[i].isDefault = i === chosenDefaultIdx;
  }

  return normalized;
}

export async function buildCollectionDetailDto(
  collection: CollectionRow,
  principal: AuthPrincipal
): Promise<CollectionDetailDto> {
  const isGuest = principal.type === 'guest';
  const [fields, statusLabels, trackedMembers, countRes] = await Promise.all([
    loadCollectionFields(collection.id),
    isGuest ? Promise.resolve([]) : loadCollectionStatusLabels(collection.id),
    isGuest ? Promise.resolve([]) : getTrackedMembersForCollection(collection),
    query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM collection_items WHERE collection_id = $1',
      [collection.id]
    ),
  ]);

  const visibleFields = isGuest ? fields.filter((f) => !f.hiddenFromGuests) : fields;

  return {
    id: collection.id,
    name: collection.name,
    description: collection.description,
    icon: collection.icon,
    accentColor: collection.accent_color,
    ownerUserId: collection.owner_user_id,
    ownerDisplayName: collection.owner_display_name || '',
    familyId: collection.family_id,
    familyName: collection.family_name ?? null,
    statusTrackingEnabled: isGuest ? false : collection.status_tracking_enabled,
    statusTrackerName: isGuest ? '' : collection.status_tracker_name,
    itemCount: Number(countRes.rows[0]?.count ?? 0),
    fields: visibleFields,
    statusLabels,
    trackedMembers,
    canEdit: !isGuest,
    createdAt: collection.created_at.toISOString(),
    updatedAt: collection.updated_at.toISOString(),
  };
}

export function registerCollectionRoutes(app: Express): void {
  // GET /api/collections
  app.get('/api/collections', requireAuth, async (req: Request, res: Response) => {
    try {
      const principal = req.authPrincipal!;

      if (principal.type === 'guest') {
        const result = await query<{
          id: string;
          name: string;
          description: string;
          icon: string;
          accent_color: string;
          owner_user_id: string;
          owner_display_name: string;
          family_id: string | null;
          family_name: string | null;
          item_count: string;
          visible_field_count: string;
          created_at: Date;
          updated_at: Date;
        }>(
          `SELECT
             c.id,
             c.name,
             c.description,
             c.icon,
             c.accent_color,
             c.owner_user_id,
             u.display_name AS owner_display_name,
             c.family_id,
             f.name AS family_name,
             (SELECT COUNT(*)::text FROM collection_items ci WHERE ci.collection_id = c.id) AS item_count,
             (SELECT COUNT(*)::text FROM collection_fields cf WHERE cf.collection_id = c.id AND cf.hidden_from_guests = FALSE) AS visible_field_count,
             c.created_at,
             c.updated_at
           FROM collections c
           JOIN guest_collection_access gca ON gca.collection_id = c.id
           JOIN users u ON u.id = c.owner_user_id
           LEFT JOIN families f ON f.id = c.family_id
           WHERE gca.guest_id = $1
           ORDER BY c.name ASC`,
          [principal.guestId]
        );

        res.json({
          collections: result.rows.map((r) => ({
            id: r.id,
            name: r.name,
            description: r.description,
            icon: r.icon,
            accentColor: r.accent_color,
            ownerUserId: r.owner_user_id,
            ownerDisplayName: r.owner_display_name,
            familyId: r.family_id,
            familyName: r.family_name,
            statusTrackingEnabled: false,
            statusTrackerName: '',
            itemCount: Number(r.item_count),
            fieldCount: Number(r.visible_field_count),
            canEdit: false,
            showInTabs: true,
            tabSortOrder: null,
            createdAt: r.created_at.toISOString(),
            updatedAt: r.updated_at.toISOString(),
          })),
        });
        return;
      }

      const result = await query<{
        id: string;
        name: string;
        description: string;
        icon: string;
        accent_color: string;
        owner_user_id: string;
        owner_display_name: string;
        family_id: string | null;
        family_name: string | null;
        status_tracking_enabled: boolean;
        status_tracker_name: string;
        item_count: string;
        field_count: string;
        show_in_tabs: boolean | null;
        tab_sort_order: number | null;
        created_at: Date;
        updated_at: Date;
      }>(
        `SELECT
           c.id,
           c.name,
           c.description,
           c.icon,
           c.accent_color,
           c.owner_user_id,
           u.display_name AS owner_display_name,
           c.family_id,
           f.name AS family_name,
           c.status_tracking_enabled,
           c.status_tracker_name,
           (SELECT COUNT(*)::text FROM collection_items ci WHERE ci.collection_id = c.id) AS item_count,
           (SELECT COUNT(*)::text FROM collection_fields cf WHERE cf.collection_id = c.id) AS field_count,
           utp.show_in_tabs,
           utp.sort_order AS tab_sort_order,
           c.created_at,
           c.updated_at
         FROM collections c
         JOIN users u ON u.id = c.owner_user_id
         LEFT JOIN families f ON f.id = c.family_id
         LEFT JOIN user_collection_tab_prefs utp
           ON utp.collection_id = c.id AND utp.user_id = $1
         WHERE c.owner_user_id = $1
            OR c.family_id IN (SELECT family_id FROM family_members WHERE user_id = $1)
         ORDER BY (c.family_id IS NULL) ASC, c.created_at DESC`,
        [principal.userId]
      );

      res.json({
        collections: result.rows.map((r) => ({
          id: r.id,
          name: r.name,
          description: r.description,
          icon: r.icon,
          accentColor: r.accent_color,
          ownerUserId: r.owner_user_id,
          ownerDisplayName: r.owner_display_name,
          familyId: r.family_id,
          familyName: r.family_name,
          statusTrackingEnabled: r.status_tracking_enabled,
          statusTrackerName: r.status_tracker_name,
          itemCount: Number(r.item_count),
          fieldCount: Number(r.field_count),
          canEdit: true,
          showInTabs: r.show_in_tabs ?? true,
          tabSortOrder: r.tab_sort_order ?? null,
          createdAt: r.created_at.toISOString(),
          updatedAt: r.updated_at.toISOString(),
        })),
      });
    } catch (err) {
      console.error('[Collections] GET list error:', err);
      res.status(500).json({ error: 'Failed to load collections.' });
    }
  });

  // PUT /api/preferences/tabs
  app.put('/api/preferences/tabs', requireUser, async (req: Request, res: Response) => {
    try {
      const user = req.authPrincipal as UserPrincipal;
      const rawTabs: unknown = req.body?.tabs;

      if (!Array.isArray(rawTabs)) {
        res.status(400).json({ error: 'tabs must be an array.' });
        return;
      }
      if (rawTabs.length > 200) {
        res.status(400).json({ error: 'At most 200 tab preferences may be submitted at once.' });
        return;
      }

      const seenIds = new Set<string>();
      const normalized: TabPreferenceInput[] = [];

      for (let i = 0; i < rawTabs.length; i++) {
        const entry = rawTabs[i];
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
          res.status(400).json({ error: `Invalid tab preference at position ${i + 1}.` });
          return;
        }
        const obj = entry as Record<string, unknown>;
        if (typeof obj.collectionId !== 'string' || !isUuid(obj.collectionId)) {
          res.status(400).json({ error: `Invalid collectionId at position ${i + 1}.` });
          return;
        }
        const collectionId = obj.collectionId.trim().toLowerCase();
        if (seenIds.has(collectionId)) {
          res.status(400).json({ error: `Duplicate collectionId "${collectionId}" in tabs.` });
          return;
        }
        seenIds.add(collectionId);

        if (typeof obj.showInTabs !== 'boolean') {
          res.status(400).json({ error: `showInTabs must be a boolean at position ${i + 1}.` });
          return;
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
          res.status(400).json({
            error: `sortOrder must be an integer between 0 and 100000 at position ${i + 1}.`,
          });
          return;
        }

        normalized.push({
          collectionId,
          showInTabs: obj.showInTabs,
          sortOrder,
        });
      }

      await withTransaction(async (client) => {
        const accessibleRes = await client.query<{ id: string }>(
          `SELECT c.id
           FROM collections c
           WHERE c.owner_user_id = $1
              OR c.family_id IN (SELECT family_id FROM family_members WHERE user_id = $1)`,
          [user.userId]
        );
        const accessibleIds = accessibleRes.rows.map((r) => r.id);
        const accessibleSet = new Set(accessibleIds);

        for (const tab of normalized) {
          if (!accessibleSet.has(tab.collectionId)) {
            throw new HttpError(
              403,
              'You do not have access to one or more specified collections.'
            );
          }
        }

        if (accessibleIds.length === 0) {
          await client.query(
            'DELETE FROM user_collection_tab_prefs WHERE user_id = $1',
            [user.userId]
          );
        } else {
          await client.query(
            `DELETE FROM user_collection_tab_prefs
             WHERE user_id = $1 AND NOT (collection_id = ANY($2::uuid[]))`,
            [user.userId, accessibleIds]
          );
        }

        for (const tab of normalized) {
          await client.query(
            `INSERT INTO user_collection_tab_prefs (user_id, collection_id, show_in_tabs, sort_order, updated_at)
             VALUES ($1, $2, $3, $4, NOW())
             ON CONFLICT (user_id, collection_id)
             DO UPDATE SET
               show_in_tabs = EXCLUDED.show_in_tabs,
               sort_order = EXCLUDED.sort_order,
               updated_at = NOW()`,
            [user.userId, tab.collectionId, tab.showInTabs, tab.sortOrder]
          );
        }
      });

      const sortedTabs = [...normalized].sort((a, b) => a.sortOrder - b.sortOrder);
      res.json({ tabs: sortedTabs });
    } catch (err) {
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error('[Collections] PUT /api/preferences/tabs error:', err);
      res.status(500).json({ error: 'Failed to save navigation tab preferences.' });
    }
  });

  // POST /api/collections
  app.post('/api/collections', requireUser, async (req: Request, res: Response) => {
    try {
      const user = req.authPrincipal as UserPrincipal;
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const description =
        typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 500) : '';
      const rawIcon = typeof req.body?.icon === 'string' ? req.body.icon.trim() : 'layers';
      const icon = ALLOWED_ICONS.has(rawIcon) ? rawIcon : 'layers';
      const rawAccent =
        typeof req.body?.accentColor === 'string' ? req.body.accentColor.trim().toLowerCase() : 'amber';
      const accentColor: StatusColor = ALLOWED_STATUS_COLORS.includes(rawAccent as StatusColor)
        ? (rawAccent as StatusColor)
        : 'amber';

      if (!name || name.length > 100) {
        res.status(400).json({ error: 'Collection name is required (max 100 characters).' });
        return;
      }

      let familyId: string | null = null;
      if (req.body?.familyId) {
        if (typeof req.body.familyId !== 'string' || !isUuid(req.body.familyId)) {
          res.status(400).json({ error: 'Invalid familyId.' });
          return;
        }
        if (!(await isFamilyMember(req.body.familyId, user.userId))) {
          res.status(403).json({ error: 'You are not a member of the selected family.' });
          return;
        }
        familyId = req.body.familyId;
      }

      const statusTrackingEnabled = Boolean(req.body?.statusTrackingEnabled);
      const statusTrackerName =
        typeof req.body?.statusTrackerName === 'string' && req.body.statusTrackerName.trim()
          ? req.body.statusTrackerName.trim().slice(0, 60)
          : 'Status';

      const fields = normalizeFieldsInput(req.body?.fields);
      const statusLabels = normalizeStatusLabelsInput(
        req.body?.statusLabels,
        statusTrackingEnabled
      );

      const createdId = await withTransaction(async (client) => {
        const colRes = await client.query<{ id: string }>(
          `INSERT INTO collections (
             name, description, icon, accent_color, owner_user_id, family_id,
             status_tracking_enabled, status_tracker_name
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id`,
          [
            name,
            description,
            icon,
            accentColor,
            user.userId,
            familyId,
            statusTrackingEnabled,
            statusTrackerName,
          ]
        );
        const colId = colRes.rows[0].id;

        for (const f of fields) {
          await client.query(
            `INSERT INTO collection_fields (
               collection_id, field_key, catalog_key, label, field_type, options,
               is_required, hidden_from_guests, show_on_card, is_filterable, sort_order
             )
             VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11)`,
            [
              colId,
              f.fieldKey,
              f.catalogKey,
              f.label,
              f.fieldType,
              JSON.stringify(f.options),
              f.isRequired,
              f.hiddenFromGuests,
              f.showOnCard,
              f.isFilterable,
              f.sortOrder,
            ]
          );
        }

        for (const s of statusLabels) {
          await client.query(
            `INSERT INTO collection_status_labels (
               collection_id, label, color, is_default, tracks_completion_date, sort_order
             )
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [colId, s.label, s.color, s.isDefault, s.tracksCompletionDate, s.sortOrder]
          );
        }

        return colId;
      });

      const createdRow = await getCollectionRow(createdId);
      const detail = await buildCollectionDetailDto(createdRow!, user);
      res.status(201).json({ collection: detail });
    } catch (err) {
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error('[Collections] POST error:', err);
      res.status(500).json({ error: 'Failed to create collection.' });
    }
  });

  // GET /api/collections/:id
  app.get('/api/collections/:id', requireAuth, async (req: Request, res: Response) => {
    try {
      const principal = req.authPrincipal!;
      const collection = await assertCanReadCollection(principal, req.params.id);
      const detail = await buildCollectionDetailDto(collection, principal);
      res.json({ collection: detail });
    } catch (err) {
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error('[Collections] GET detail error:', err);
      res.status(500).json({ error: 'Failed to load collection.' });
    }
  });

  // PUT /api/collections/:id
  app.put('/api/collections/:id', requireUser, async (req: Request, res: Response) => {
    try {
      const user = req.authPrincipal as UserPrincipal;
      const existing = await assertCanModifyCollection(user, req.params.id);

      const name =
        typeof req.body?.name === 'string' ? req.body.name.trim() : existing.name;
      const description =
        typeof req.body?.description === 'string'
          ? req.body.description.trim().slice(0, 500)
          : existing.description;
      const rawIcon = typeof req.body?.icon === 'string' ? req.body.icon.trim() : existing.icon;
      const icon = ALLOWED_ICONS.has(rawIcon) ? rawIcon : existing.icon;
      const rawAccent =
        typeof req.body?.accentColor === 'string'
          ? req.body.accentColor.trim().toLowerCase()
          : existing.accent_color;
      const accentColor: StatusColor = ALLOWED_STATUS_COLORS.includes(rawAccent as StatusColor)
        ? (rawAccent as StatusColor)
        : (existing.accent_color as StatusColor);

      if (!name || name.length > 100) {
        res.status(400).json({ error: 'Collection name is required (max 100 characters).' });
        return;
      }

      let familyId: string | null = existing.family_id;
      if (req.body?.familyId !== undefined) {
        if (req.body.familyId === null || req.body.familyId === '') {
          familyId = null;
        } else if (typeof req.body.familyId === 'string' && isUuid(req.body.familyId)) {
          if (!(await isFamilyMember(req.body.familyId, user.userId))) {
            res.status(403).json({ error: 'You are not a member of the selected family.' });
            return;
          }
          familyId = req.body.familyId;
        } else {
          res.status(400).json({ error: 'Invalid familyId.' });
          return;
        }
      }

      const statusTrackingEnabled =
        req.body?.statusTrackingEnabled !== undefined
          ? Boolean(req.body.statusTrackingEnabled)
          : existing.status_tracking_enabled;
      const statusTrackerName =
        typeof req.body?.statusTrackerName === 'string' && req.body.statusTrackerName.trim()
          ? req.body.statusTrackerName.trim().slice(0, 60)
          : existing.status_tracker_name;

      const fieldsToSync =
        req.body?.fields !== undefined ? normalizeFieldsInput(req.body.fields) : null;
      const statusLabelsToSync =
        req.body?.statusLabels !== undefined
          ? normalizeStatusLabelsInput(req.body.statusLabels, statusTrackingEnabled)
          : null;

      await withTransaction(async (client) => {
        await client.query(
          `UPDATE collections
           SET name = $1,
               description = $2,
               icon = $3,
               accent_color = $4,
               family_id = $5,
               status_tracking_enabled = $6,
               status_tracker_name = $7,
               updated_at = NOW()
           WHERE id = $8`,
          [
            name,
            description,
            icon,
            accentColor,
            familyId,
            statusTrackingEnabled,
            statusTrackerName,
            existing.id,
          ]
        );

        if (fieldsToSync) {
          const existingFieldsRes = await client.query<{ id: string; field_key: string }>(
            'SELECT id, field_key FROM collection_fields WHERE collection_id = $1',
            [existing.id]
          );
          const existingById = new Map(existingFieldsRes.rows.map((r) => [r.id, r]));
          const existingByKey = new Map(existingFieldsRes.rows.map((r) => [r.field_key, r]));
          const keptIds = new Set<string>();

          // Delete removed fields first so renamed fieldKeys never collide with old ones
          const targetIds = new Set<string>();
          for (const f of fieldsToSync) {
            const matched = (f.id && existingById.get(f.id)) || existingByKey.get(f.fieldKey);
            if (matched) targetIds.add(matched.id);
          }
          for (const oldRow of existingFieldsRes.rows) {
            if (!targetIds.has(oldRow.id)) {
              await client.query('DELETE FROM collection_fields WHERE id = $1', [oldRow.id]);
            }
          }

          for (const f of fieldsToSync) {
            const matched = (f.id && existingById.get(f.id)) || existingByKey.get(f.fieldKey);
            if (matched) {
              keptIds.add(matched.id);
              await client.query(
                `UPDATE collection_fields
                 SET field_key = $1,
                     catalog_key = $2,
                     label = $3,
                     field_type = $4,
                     options = $5::jsonb,
                     is_required = $6,
                     hidden_from_guests = $7,
                     show_on_card = $8,
                     is_filterable = $9,
                     sort_order = $10
                 WHERE id = $11`,
                [
                  f.fieldKey,
                  f.catalogKey,
                  f.label,
                  f.fieldType,
                  JSON.stringify(f.options),
                  f.isRequired,
                  f.hiddenFromGuests,
                  f.showOnCard,
                  f.isFilterable,
                  f.sortOrder,
                  matched.id,
                ]
              );
            } else {
              await client.query(
                `INSERT INTO collection_fields (
                   collection_id, field_key, catalog_key, label, field_type, options,
                   is_required, hidden_from_guests, show_on_card, is_filterable, sort_order
                 )
                 VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11)`,
                [
                  existing.id,
                  f.fieldKey,
                  f.catalogKey,
                  f.label,
                  f.fieldType,
                  JSON.stringify(f.options),
                  f.isRequired,
                  f.hiddenFromGuests,
                  f.showOnCard,
                  f.isFilterable,
                  f.sortOrder,
                ]
              );
            }
          }
          void keptIds;
        }

        if (statusLabelsToSync) {
          const existingLabelsRes = await client.query<{ id: string }>(
            'SELECT id FROM collection_status_labels WHERE collection_id = $1',
            [existing.id]
          );
          const existingIds = new Set(existingLabelsRes.rows.map((r) => r.id));
          const keptIds = new Set<string>();

          for (const label of statusLabelsToSync) {
            if (label.id && existingIds.has(label.id)) {
              keptIds.add(label.id);
              await client.query(
                `UPDATE collection_status_labels
                 SET label = $1,
                     color = $2,
                     is_default = $3,
                     tracks_completion_date = $4,
                     sort_order = $5
                 WHERE id = $6 AND collection_id = $7`,
                [
                  label.label,
                  label.color,
                  label.isDefault,
                  label.tracksCompletionDate,
                  label.sortOrder,
                  label.id,
                  existing.id,
                ]
              );
            } else {
              const ins = await client.query<{ id: string }>(
                `INSERT INTO collection_status_labels (
                   collection_id, label, color, is_default, tracks_completion_date, sort_order
                 )
                 VALUES ($1, $2, $3, $4, $5, $6)
                 RETURNING id`,
                [
                  existing.id,
                  label.label,
                  label.color,
                  label.isDefault,
                  label.tracksCompletionDate,
                  label.sortOrder,
                ]
              );
              keptIds.add(ins.rows[0].id);
            }
          }

          for (const oldId of existingIds) {
            if (!keptIds.has(oldId)) {
              await client.query('DELETE FROM collection_status_labels WHERE id = $1', [oldId]);
            }
          }
        }
      });

      const updatedRow = await getCollectionRow(existing.id);
      const detail = await buildCollectionDetailDto(updatedRow!, user);
      res.json({ collection: detail });
    } catch (err) {
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error('[Collections] PUT error:', err);
      res.status(500).json({ error: 'Failed to update collection.' });
    }
  });

  // DELETE /api/collections/:id
  app.delete('/api/collections/:id', requireUser, async (req: Request, res: Response) => {
    try {
      const user = req.authPrincipal as UserPrincipal;
      const collection = await assertCanModifyCollection(user, req.params.id);

      await query('DELETE FROM collections WHERE id = $1', [collection.id]);
      await deleteCollectionUploads(collection.id);

      res.json({ ok: true });
    } catch (err) {
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error('[Collections] DELETE error:', err);
      res.status(500).json({ error: 'Failed to delete collection.' });
    }
  });
}
