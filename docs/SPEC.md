# Technical Specification: Status Progress Dashboard & Customizable Collection Quick-Switch Tabs

**Status:** Approved for Implementation  
**Target Repository:** `Dmitriy-Butramyou/home-collection`  
**Pipeline:** `architect` → `engineer` (3 parallel non-overlapping slices) → `tester` → `reviewer`

---

## 1. Problem Statement & Goals

Home Collection currently displays status-tracked collections (such as *Books Library*, *Movies & Shows*, and *Board Games*) with a generic summary strip and filter dropdowns, and requires navigating back to the Home screen whenever switching between collections.

This specification defines two tightly integrated upgrades built in the existing warm editorial light theme (`#FAF9F6` parchment canvas, white cards, `Cormorant Garamond` `.font-editorial` headings, `Plus Jakarta Sans` UI copy, `stone-900` / `amber` / `emerald` accents):

1. **Collection Status Progress Dashboard & Quick-Select Filters**
   - Automatically renders at the top of `CollectionWorkspace` for any collection with `statusTrackingEnabled === true` (and non-guest principals).
   - Provides a **Progress Hero Card** with active member badge, inline **family member switcher** (defaulting to the signed-in user when multiple members are tracked), up to **3 semantic status metric tiles** (Completed, In Progress, Backlog), and a **Completion Progress Bar**.
   - Provides a **Currently In Progress** card strip (e.g., *Currently Reading Now (7)*) with cover thumbnail, status badge, title, secondary subtitle (author/artist/etc.), and a **one-click `Finish` button** that marks the item complete with today's date without opening the modal.
   - Provides **Quick-Select Filter Pills** (`All`, backlog, in-progress, completed, plus any additional custom labels) with live **unfiltered** counts and a right-aligned count summary (`Showing X items` / `Showing X of Y items`), synchronized with search, dynamic field filters, sort, and Grid/List view.

2. **Customizable Collection Quick-Switch Tabs (Desktop Top Bar, Mobile Bottom Bar, Settings)**
   - **Desktop (`md` and up):** Centered quick-switch collection tab bar in `Navbar` showing enabled collections with icon, truncated name, and live item count badge.
   - **Mobile (`< md`):** Fixed bottom tab bar (`MobileBottomNav`) with `env(safe-area-inset-bottom)` safe-area padding containing `Home`, enabled collection tabs (horizontally scrollable if many), and `Settings` (for registered users), with bottom clearance for page content and toast notifications.
   - **Per-User PostgreSQL Persistence:** New `user_collection_tab_prefs` table (migration `003_user_navigation_tabs.sql`), `GET /api/collections` enrichment, `PUT /api/preferences/tabs` endpoint, `localGuestStore` parity, and a **Navigation Tabs** section inside `SettingsPage` where users toggle visibility and reorder tabs (`Up` / `Down`).

---

## 2. Parallel File Ownership Slices (Strictly Non-Overlapping)

Parallel `engineer` subagents **MUST ONLY** create or modify files in their assigned slice. No file appears in more than one slice.

| Slice | Owner Role | Exact Files (Create / Modify) |
| --- | --- | --- |
| **Slice A** | Shared Types, Core Logic, Migration, Backend API & Tests | `migrations/003_user_navigation_tabs.sql` (NEW)<br>`src/types.ts` (MODIFY)<br>`src/lib/statusProgress.ts` (NEW)<br>`src/lib/localGuestStore.ts` (MODIFY)<br>`src/server/collections.ts` (MODIFY)<br>`src/server/items.ts` (MODIFY)<br>`tests/unit/statusProgress.test.ts` (NEW)<br>`tests/unit/localGuestStore.test.ts` (MODIFY)<br>`tests/integration/api.integration.mjs` (MODIFY) |
| **Slice B** | Progress Dashboard & Workspace UI | `src/components/StatusProgressDashboard.tsx` (NEW)<br>`src/components/CollectionWorkspace.tsx` (MODIFY) |
| **Slice C** | Navigation Tabs, Mobile Bottom Nav & Settings UI | `src/components/TabPreferencesPanel.tsx` (NEW)<br>`src/components/MobileBottomNav.tsx` (NEW)<br>`src/components/Navbar.tsx` (MODIFY)<br>`src/components/SettingsPage.tsx` (MODIFY)<br>`src/App.tsx` (MODIFY) |

> **Coordination Rule:** Slice B and Slice C MUST import types exclusively from `src/types.ts` and pure helpers from `src/lib/statusProgress.ts` matching the exact contracts defined in Sections 4–7 below. Cross-slice component prop contracts (`CollectionWorkspaceProps`) are frozen in Section 6.2 so Slice B and Slice C integrate cleanly without editing each other's files.

---

## 3. Database Migration Plan

### 3.1 `migrations/003_user_navigation_tabs.sql` (NEW)

Must be strictly idempotent (`IF NOT EXISTS`) and uphold foreign key cascade deletion so removing a user or a collection cleans up tab preferences automatically:

```sql
-- Per-user navigation tab visibility and ordering for quick-switch collection tabs
CREATE TABLE IF NOT EXISTS user_collection_tab_prefs (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  collection_id UUID NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  show_in_tabs BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, collection_id)
);

CREATE INDEX IF NOT EXISTS idx_user_tab_prefs_user
  ON user_collection_tab_prefs(user_id, sort_order);
```

- Do **not** edit `001_initial_schema.sql` or `002_user_roles_and_approval.sql`.
- `src/lib/migrate.ts` automatically discovers and applies `003_user_navigation_tabs.sql` in lexical order on startup and via `npm run db:migrate`.

---

## 4. Exact Shared TypeScript Contracts & Pure Helpers

### 4.1 `src/types.ts` (MODIFY)

1. Extend `CollectionSummary` with two optional fields:
   ```ts
   export interface CollectionSummary {
     // ...existing fields unchanged...
     showInTabs?: boolean;
     tabSortOrder?: number | null;
   }
   ```

2. Export the following new interfaces:
   ```ts
   export interface TabPreferenceInput {
     collectionId: string;
     showInTabs: boolean;
     sortOrder: number;
   }

   export interface MemberStatusOverview {
     userId: string;
     username: string;
     displayName: string;
     totalItems: number;
     countsByLabelId: Record<string, number>;
     inProgressItems: CollectionItem[];
   }

   export interface CollectionStatusOverview {
     inProgressLabelId: string | null;
     completedLabelId: string | null;
     backlogLabelId: string | null;
     members: MemberStatusOverview[];
   }
   ```

3. Extend `ItemsResponse` with optional `statusOverview`:
   ```ts
   export interface ItemsResponse {
     // ...existing fields unchanged...
     statusOverview?: CollectionStatusOverview;
   }
   ```

### 4.2 `src/lib/statusProgress.ts` (NEW)

Must be **strictly browser- and server-safe** (zero Node.js built-ins, zero DOM/window globals, zero Express imports).

#### Exported Signatures

```ts
import type {
  CollectionField,
  CollectionItem,
  CollectionStatusOverview,
  CollectionSummary,
  MemberStatusOverview,
  StatusLabel,
  TrackedMember,
} from '../types';

export interface ResolvedStatusRoles<T extends StatusLabel = StatusLabel> {
  backlogLabel: T | null;
  inProgressLabel: T | null;
  completedLabel: T | null;
}

export function resolveStatusRoles<T extends StatusLabel>(
  labels: readonly T[]
): ResolvedStatusRoles<T>;

export function buildStatusOverview(
  allItems: readonly CollectionItem[],
  trackedMembers: readonly TrackedMember[],
  statusLabels: readonly StatusLabel[],
  maxInProgressPerMember?: number
): CollectionStatusOverview;

export function sortCollectionsForTabs<
  T extends Pick<CollectionSummary, 'id' | 'tabSortOrder'>
>(collections: readonly T[]): T[];

export function getSecondarySubtitle(
  item: Pick<CollectionItem, 'data'>,
  fields: readonly CollectionField[],
  titleFieldKey?: string | null
): string | null;
```

#### Exact Behavior Specifications

1. **`resolveStatusRoles(labels)`**
   - Create a shallow copy ordered by `a.sortOrder - b.sortOrder` (preserving original index on ties).
   - If empty, return `{ backlogLabel: null, inProgressLabel: null, completedLabel: null }`.
   - Regex definitions (case-insensitive):
     - `COMPLETED_REGEX = /\b(finish(?:ed)?|complet(?:ed|e)?|done|watched|played|spun)\b/i`
     - `BACKLOG_REGEX = /\b(not\s+\w+|to[-\s]\w+|unplayed|unread|unwatched|wishlist|backlog|queue|want\s+to)\b/i`
     - `IN_PROGRESS_REGEX = /\b(reading|watching|playing|listening|in\s+progress|currently|current|active|ongoing)\b/i`
   - **`completedLabel`** (must never accidentally match `"Not Read"`):
     1. Among labels with `tracksCompletionDate === true`: pick the first matching `COMPLETED_REGEX`, else the first with `tracksCompletionDate === true`.
     2. Else pick the first label matching `COMPLETED_REGEX` (preferring non-default labels first).
     3. Else if `sorted.length >= 2`, pick the last non-default label (or `sorted[sorted.length - 1]` if all are default).
     4. Else `null`.
   - **`backlogLabel`** (chosen from `remaining = sorted.filter(l => l !== completedLabel)`):
     1. First label in `remaining` with `isDefault === true`.
     2. Else first label in `remaining` matching `BACKLOG_REGEX`.
     3. Else `remaining[0] ?? null`.
   - **`inProgressLabel`** (chosen from `rest = sorted.filter(l => l !== completedLabel && l !== backlogLabel)`):
     1. If `rest.length === 0`, return `null` (so 2-label collections like `'Unplayed' / 'Spun'` cleanly return `inProgressLabel: null`).
     2. First label in `rest` matching `IN_PROGRESS_REGEX`.
     3. Else if `sorted.length >= 3`, `rest[0]`.
     4. Else `null`.

2. **`buildStatusOverview(allItems, trackedMembers, statusLabels, maxInProgressPerMember = 24)`**
   - Calls `resolveStatusRoles(statusLabels)`.
   - `inProgressLabelId = roles.inProgressLabel?.id ?? null`
   - `completedLabelId = roles.completedLabel?.id ?? null`
   - `backlogLabelId = roles.backlogLabel?.id ?? null`
   - `defaultLabelId = statusLabels.find((l) => l.isDefault)?.id ?? statusLabels[0]?.id ?? null`
   - `cap = Math.max(0, Math.floor(maxInProgressPerMember))`
   - For each `member` of `trackedMembers`:
     - Initialize `countsByLabelId: Record<string, number> = {}` with `0` for every label in `statusLabels` having a non-empty `id`.
     - Iterate over `allItems` (always the **full unfiltered** collection items):
       - Find `entry = item.memberStatuses.find((s) => s.userId === member.id)`.
       - `effectiveLabelId = entry?.statusLabelId ?? defaultLabelId`.
       - If `effectiveLabelId`, increment `countsByLabelId[effectiveLabelId] = (countsByLabelId[effectiveLabelId] ?? 0) + 1`.
       - If `inProgressLabelId && effectiveLabelId === inProgressLabelId`: collect `{ item, sortKey: entry?.updatedAt || item.updatedAt || item.createdAt || '' }`.
     - Sort `inProgress` candidates by `sortKey DESC` (`b.sortKey.localeCompare(a.sortKey)`), tie-breaking by `b.item.updatedAt.localeCompare(a.item.updatedAt)` then `a.item.id.localeCompare(b.item.id)`.
     - Slice to `cap` and map to `CollectionItem[]`.
     - Emit `MemberStatusOverview`: `{ userId: member.id, username: member.username, displayName: member.displayName, totalItems: allItems.length, countsByLabelId, inProgressItems }`.
   - Return `{ inProgressLabelId, completedLabelId, backlogLabelId, members }`.

3. **`sortCollectionsForTabs(collections)`**
   - Returns a new array (never mutates `collections`).
   - Collections where `typeof c.tabSortOrder === 'number' && Number.isFinite(c.tabSortOrder)` appear first, sorted by `tabSortOrder ASC` (stable by original index on tie).
   - Collections where `tabSortOrder === null || tabSortOrder === undefined` appear after saved ones in their original array order.

4. **`getSecondarySubtitle(item, fields, titleFieldKey)`**
   - Priority keys: `['author', 'artist_or_band', 'publisher', 'genre', 'group']`.
   - Helper `readString(key)`: reads `item.data[key]`; returns trimmed string if `val !== null && val !== undefined && String(val).trim() !== ''`, else `null`.
   - First pass: iterate priority keys in order; if a field with that `fieldKey` exists in `fields`, `field.fieldKey !== titleFieldKey`, `field.fieldType !== 'image'`, and `readString(field.fieldKey)` is non-null, return it.
   - Second pass: iterate `fields` in order; find the first field with `field.fieldKey !== titleFieldKey` and `(field.fieldType === 'text' || field.fieldType === 'select')` whose `readString(field.fieldKey)` is non-null, and return it.
   - Otherwise return `null`.

---

## 5. Backend API & Local Guest Store Contracts

### 5.1 `src/server/collections.ts` (MODIFY)

#### A. `GET /api/collections`
- **Guest principal (`principal.type === 'guest'`):**
  - Keep existing SQL query and Guest privacy fields (`statusTrackingEnabled: false`, `statusTrackerName: ''`, `canEdit: false`).
  - Add `showInTabs: true` and `tabSortOrder: null` to every collection summary object.
- **Registered user principal (`principal.type === 'user'`):**
  - Extend SQL query with:
    ```sql
    LEFT JOIN user_collection_tab_prefs utp
      ON utp.collection_id = c.id AND utp.user_id = $1
    ```
  - Select `utp.show_in_tabs` and `utp.sort_order AS tab_sort_order`.
  - Include in each mapped summary object:
    ```ts
    showInTabs: r.show_in_tabs ?? true,
    tabSortOrder: r.tab_sort_order ?? null,
    ```
  - Preserve existing `ORDER BY (c.family_id IS NULL) ASC, c.created_at DESC` so `CollectionsHome` ordering remains unchanged.

#### B. `PUT /api/preferences/tabs` (NEW route inside `registerCollectionRoutes`)
- **Middleware:** `requireUser` (in addition to global `enforceGuestReadOnly`).
  - Unauthenticated → `401`.
  - Guest session → `403`.
- **Request Body:**
  ```json
  {
    "tabs": [
      { "collectionId": "uuid", "showInTabs": true, "sortOrder": 0 },
      { "collectionId": "uuid", "showInTabs": false, "sortOrder": 1 }
    ]
  }
  ```
- **Validation Rules (return `400` on violation):**
  1. `req.body?.tabs` must be an `Array`.
  2. `tabs.length <= 200`.
  3. For each entry at index `i`:
     - Must be a non-null plain object.
     - `collectionId` must be a string passing `isUuid(collectionId)`.
     - No duplicate `collectionId` values within `tabs`.
     - `showInTabs` must satisfy `typeof entry.showInTabs === 'boolean'`.
     - `sortOrder`: if `entry.sortOrder === undefined`, default to `i`; otherwise must satisfy `typeof entry.sortOrder === 'number' && Number.isInteger(entry.sortOrder) && entry.sortOrder >= 0 && entry.sortOrder <= 100000`.
- **Authorization Rules (return `403` on violation):**
  - Query all collection IDs accessible to `user.userId`:
    ```sql
    SELECT c.id
    FROM collections c
    WHERE c.owner_user_id = $1
       OR c.family_id IN (SELECT family_id FROM family_members WHERE user_id = $1)
    ```
  - If **any** submitted `collectionId` is not in the accessible ID set, return `403` with `{ error: 'You do not have access to one or more specified collections.' }`. (Returns `403` uniformly for unauthorized or nonexistent IDs to prevent existence-oracle leaks.)
- **Transactional Write (`withTransaction`):**
  1. Prune stale rows for collections the user can no longer access:
     - If `accessibleIds.length === 0`: `DELETE FROM user_collection_tab_prefs WHERE user_id = $1`.
     - Else: `DELETE FROM user_collection_tab_prefs WHERE user_id = $1 AND NOT (collection_id = ANY($2::uuid[]))`.
  2. Upsert each normalized entry:
     ```sql
     INSERT INTO user_collection_tab_prefs (user_id, collection_id, show_in_tabs, sort_order, updated_at)
     VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (user_id, collection_id)
     DO UPDATE SET
       show_in_tabs = EXCLUDED.show_in_tabs,
       sort_order = EXCLUDED.sort_order,
       updated_at = NOW()
     ```
- **Response (`200 OK`):**
  ```json
  {
    "tabs": [
      { "collectionId": "uuid", "showInTabs": true, "sortOrder": 0 }
    ]
  }
  ```
  Sorted by `sortOrder ASC`.

### 5.2 `src/server/items.ts` (MODIFY)

- Type `MemberStatusEntryDto.statusColor` as `StatusColor` (matching `StatusLabelDto.color` and `src/types.ts`).
- In `GET /api/collections/:id/items`:
  - After hydrating `allHydrated` and computing `paginated`:
  - Build a shared local-image resolution helper memoized by `item.id` (`Map<string, Promise<Record<string, string>>>`) so any item appearing in both `paginated` and `statusOverview.members[].inProgressItems` only resolves `resolveItemLocalImages(collection.id, item.data, visibleFields, 'background')` once.
  - **Only when `!isGuest && collection.status_tracking_enabled && statusLabels.length > 0 && trackedMembers.length > 0`:**
    1. Call `const rawOverview = buildStatusOverview(allHydrated, trackedMembers, statusLabels)`.
    2. Attach resolved `localImages` (only when `Object.keys(localImages).length > 0`) to every item inside `rawOverview.members[].inProgressItems`.
    3. Include `statusOverview` in the JSON payload.
  - **When `isGuest === true` OR `!collection.status_tracking_enabled` OR `statusLabels.length === 0` OR `trackedMembers.length === 0`:**
    - **Omit** the `statusOverview` property from the JSON response completely.
  - Note: `buildStatusOverview` ALWAYS receives `allHydrated` (unfiltered), so counts and `inProgressItems` stay accurate even when `q`, `filter_*`, `statusUserId`, or `statusLabelId` filters are active.

### 5.3 `src/lib/localGuestStore.ts` (MODIFY)

- Extend `LocalGuestStoreData`:
  ```ts
  export interface LocalGuestStoreData {
    version: 1;
    pendingMigrationFor: LocalGuestPendingMigration | null;
    collections: LocalStoredCollection[];
    itemsByCollection: Record<string, LocalStoredItem[]>;
    tabPrefs?: Record<string, { showInTabs: boolean; sortOrder: number }>;
  }
  ```
- In `readLocalGuestStore()`: preserve `tabPrefs` when present as an object (defaulting to `{}`).
- In `deleteLocalCollection()` and `removeMigratedLocalCollection()`: delete `store.tabPrefs?.[collectionId]`.
- In `toCollectionSummary()` / `listLocalCollectionSummaries()`:
  - Populate `showInTabs: pref ? Boolean(pref.showInTabs) : true`
  - Populate `tabSortOrder: pref && typeof pref.sortOrder === 'number' ? pref.sortOrder : null`
- In `queryLocalItems()`:
  - When `col.statusTrackingEnabled && col.statusLabels.length > 0`, compute and attach `statusOverview` via `buildStatusOverview(allItems, [{ id: LOCAL_GUEST_USER_ID, username: 'local-guest', displayName: 'You' }], col.statusLabels)`.
- Export `saveLocalTabPreferences(rawTabs: unknown): { tabs: TabPreferenceInput[] }`:
  - Applies the same validation as `PUT /api/preferences/tabs` (array, max 200, valid non-duplicate IDs, boolean `showInTabs`, finite non-negative integer `sortOrder` or index fallback).
  - Verifies every `collectionId` exists in `store.collections`, throwing `new LocalGuestError(403, 'You do not have access to one or more specified collections.')` otherwise.
  - Persists to `store.tabPrefs` (pruning stale collection IDs) and returns `{ tabs: normalizedTabs }`.
- In `handleLocalGuestRequest()`:
  - Route `pathname === '/api/preferences/tabs' && method === 'PUT'` to `saveLocalTabPreferences(body.tabs)`.

---

## 6. Frontend UI Specification — Slice B (Progress Dashboard & Workspace)

### 6.1 `src/components/StatusProgressDashboard.tsx` (NEW)

#### Props Interface
```ts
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
```

#### Layout & Visual Design (Warm Editorial Light Theme)

1. **Progress Hero Card** (`bg-white border border-stone-200/90 rounded-3xl p-5 sm:p-6 shadow-xs space-y-5`):
   - **Top Row** (`flex flex-col lg:flex-row lg:items-center justify-between gap-5`):
     - **Left: Active Member Identity & Switcher**:
       - Member initial avatar: `w-11 h-11 rounded-2xl bg-stone-900 text-amber-300 font-bold text-base flex items-center justify-center uppercase shrink-0`.
       - Editorial heading (`font-editorial text-2xl sm:text-3xl font-semibold text-stone-900 leading-tight`):
         - Format tracker label by replacing trailing `/\s+Status$/i` with `' Progress'` (or `'Progress'` if `statusTrackerName` is empty/`'Status'`), e.g. `Reading Status` → `<Member>'s Reading Progress`.
       - Subtitle: `Personal progress tracker` (or `Shared family progress tracker` when `statusOverview.members.length > 1`).
       - **Member Switcher Pill Group** (rendered when `statusOverview.members.length > 1`):
         - Compact horizontal pills (`flex flex-wrap items-center gap-1.5 mt-2.5`).
         - Active member pill: `bg-stone-900 text-white shadow-2xs`; inactive: `bg-stone-100 hover:bg-stone-200/80 text-stone-700`.
         - Clicking calls `onSelectMember(member.userId)`.
     - **Right: Status Metric Tiles**:
       - Responsive grid (`grid gap-2.5 sm:gap-3` with `grid-cols-3` when 3 roles exist, `grid-cols-2` when 2 roles exist, `grid-cols-1` when 1 role exists; `lg:min-w-[380px]`).
       - Each tile is a clickable `<button type="button">` that filters by that role's label (or toggles back to All if already active):
         1. **Completed tile** (when `completedLabel` exists): emerald tint (`bg-emerald-50/70 border-emerald-200/80`), `CheckCircle2` icon, label (`completedLabel.label`), large bold count, and `<completionPct>% of collection` caption.
         2. **In Progress tile** (when `inProgressLabel` exists): amber tint (`bg-amber-50/70 border-amber-200/80`), `BookOpen` / `Clock` icon, label (`inProgressLabel.label`), large bold count, and `in progress` caption.
         3. **Backlog tile** (when `backlogLabel` exists): warm stone tint (`bg-stone-50 border-stone-200/80`), `CircleDashed` / `Bookmark` icon, label (`backlogLabel.label`), large bold count, and `remaining` caption.
       - Active ring highlight (`ring-2 ring-stone-900/20 border-stone-900`) when that tile's label is currently selected.
   - **Bottom Row: Completion Progress Bar** (shown when `completedLabel` exists):
     - Header row: left label (`Collection Completion Progress`), right summary (`<completedCount> / <totalItems> items (<completionPct>%)`).
     - Track: `w-full h-2.5 rounded-full bg-stone-100 overflow-hidden` with smooth emerald bar (`bg-gradient-to-r from-emerald-600 to-emerald-500 rounded-full transition-all duration-500`) sized to `totalItems > 0 ? Math.min(100, (completedCount / totalItems) * 100) : 0`% and `role="progressbar"` with `aria-valuenow`, `aria-valuemin={0}`, `aria-valuemax={100}`.

2. **Currently In Progress Section** (rendered only when `inProgressLabel !== null && activeMember.inProgressItems.length > 0`):
   - Heading row: amber icon + `<Currently <inProgressLabel.label> (<inProgressCount>)>` (omitting duplicate `"Currently "` if label already starts with `"Currently"`). If `inProgressCount > activeMember.inProgressItems.length`, include a `"View all <inProgressCount>"` button that selects `inProgressLabel.id`.
   - Responsive grid: `grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3`.
   - Each card:
     - White surface with subtle amber border (`bg-white border border-amber-200/80 hover:border-amber-300 rounded-2xl p-3 shadow-2xs hover:shadow-sm transition-all flex items-center gap-3 cursor-pointer`).
     - Accessible keyboard interaction (`role="button"`, `tabIndex={0}`, `Enter`/`Space` opens `onOpenItem(item)`).
     - **Left:** Cover thumbnail (`w-12 h-16 rounded-xl overflow-hidden bg-stone-50 border border-stone-200/60 p-0.5 shrink-0 flex items-center justify-center`) rendering `<CoverImage localSrc={localCoverUrl} fallbackSrc={coverUrl} alt={titleText} loading="lazy" className="max-w-full max-h-full w-auto h-auto object-contain rounded-md" />` or collection icon placeholder via `renderCollectionIcon`.
     - **Middle (`flex-1 min-w-0`):**
       - Uppercase amber badge (`text-[10px] font-bold uppercase tracking-wider text-amber-800 bg-amber-50 border border-amber-200/70 px-1.5 py-0.5 rounded-md inline-block`) displaying `inProgressLabel.label`.
       - Title (`text-sm font-semibold text-stone-900 truncate mt-1`) using `getPrimaryTitleField(collection.fields)` (fallback `'Untitled Item'`).
       - Subtitle (`text-xs text-stone-500 truncate`) using `getSecondarySubtitle(item, collection.fields, titleField?.fieldKey)`.
     - **Right (when `collection.canEdit && completedLabel?.id`):**
       - One-click emerald **`Finish`** button (`CheckCircle2` + `'Finish'` when `/finish|complet|done/i.test(completedLabel.label)`, else `completedLabel.label`).
       - Calls `e.stopPropagation()` before invoking `onQuickFinish(item, completedLabel.id)`.
       - Tracks per-item loading state (`finishingIds: Record<string, boolean>`) with `Loader2` spinner and `disabled` while saving.

3. **Quick-Select Filter Pills Row** (`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5`):
   - Left (`flex items-center gap-1.5 flex-wrap`):
     - **`All (<activeMember.totalItems>)`** pill: active when `selectedStatusLabelId === ''`.
     - Ordered status pills: `[backlogLabel, inProgressLabel, completedLabel, ...otherLabels]` (deduplicated by `id`), each displaying `<label.label> (<count>)` from `activeMember.countsByLabelId[label.id] ?? 0`.
     - A status pill is active when `selectedStatusLabelId === label.id && (selectedStatusUserId === '' || selectedStatusUserId === activeMember.userId)`.
     - Active pill style: `bg-stone-900 text-white border-stone-900 shadow-2xs`; inactive: `bg-white hover:bg-stone-50 text-stone-700 border-stone-200`.
   - Right count summary (`text-xs font-medium text-stone-500 shrink-0`):
     - When `hasActiveFilters`: `Showing <filteredTotal> of <totalUnfiltered> items`
     - Else: `Showing <filteredTotal> <filteredTotal === 1 ? 'item' : 'items'>`

### 6.2 `src/components/CollectionWorkspace.tsx` (MODIFY)

#### Frozen Cross-Slice Prop Interface (Shared with Slice C `App.tsx`)
```ts
interface CollectionWorkspaceProps {
  collectionId: string;
  currentUserId?: string;
  onBack: () => void;
  onOpenCustomize: (collection: CollectionDetail) => void;
  onItemCountChanged?: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
  refreshTrigger: number;
}
```

#### Required Changes
1. Add `activeProgressMemberId` state (`useState<string>('')`).
2. Sync `activeProgressMemberId` whenever `collectionId`, `currentUserId`, or `itemsData?.statusOverview?.members` changes:
   - If `activeProgressMemberId` exists in `members`, keep it.
   - Else if `currentUserId` exists in `members`, use `currentUserId`.
   - Else use `members[0]?.userId ?? ''`.
3. Reset `activeProgressMemberId` when `collectionId` changes (alongside existing filter resets).
4. Render `<StatusProgressDashboard>` directly above the Search/Filter card whenever `collection.statusTrackingEnabled && itemsData?.statusOverview && itemsData.statusOverview.members.length > 0`.
   - When the dashboard is rendered, keep currency summary chips (`itemsData?.summary.currencyFields`) visible if any exist, while omitting the redundant plain-text `totalItems` / `trackedMembers` summary chips (since the dashboard presents those metrics cleanly).
5. Wire member & filter synchronization:
   - `onSelectMember(nextUserId)`: sets `activeProgressMemberId(nextUserId)`; if `statusLabelId` is non-empty, also sets `statusUserId(nextUserId)`.
   - `onSelectQuickFilter(nextLabelId)`:
     - If `nextLabelId === ''`: sets `statusLabelId('')` and `statusUserId('')`.
     - Else: sets `statusLabelId(nextLabelId)` and `statusUserId(activeProgressMemberId)`.
   - In the Filter Bar's `statusUserId` `<select>` `onChange`: if `e.target.value` is non-empty, also update `activeProgressMemberId(e.target.value)` so the dashboard stays synced.
6. Update `handleUpdateStatus`:
   - Keep optimistic update of `itemsData.items` and `modalItem`, AND call `await loadItems()` immediately after the `PATCH` succeeds so `statusOverview` (counts, progress bar, `inProgressItems`) and filtered items refresh cleanly.
7. Wire `onQuickFinish(item, completedLabelId)`:
   - Look up the completed label from `collection.statusLabels`; if `tracksCompletionDate`, compute local `YYYY-MM-DD` date string (`today`), else `null`.
   - Call `await handleUpdateStatus(item.id, activeProgressMemberId, completedLabelId, completedAt)`.
   - Show confirmation toast via `onNotify(...)` (e.g., `Marked "<title>" as <completedLabel.label>.`).
8. Call `onItemCountChanged?.()` inside `DynamicItemModal`'s `onSaved` (when `isNew === true`) and `onDeleted` so desktop/mobile tab item counts update immediately.

---

## 7. Frontend UI Specification — Slice C (Navigation Tabs & Settings)

### 7.1 `src/components/TabPreferencesPanel.tsx` (NEW)

#### Props Interface
```ts
export interface TabPreferencesPanelProps {
  collections: CollectionSummary[];
  onSaved: () => Promise<void> | void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}
```

#### Behavior & UI Requirements
- Initializes `draft: Array<{ collection: CollectionSummary; showInTabs: boolean }>` from `sortCollectionsForTabs(collections)`.
- Tracks `isDirty` so background refreshes do **not** wipe unsaved user edits (only syncs `draft` from `collections` when `!isDirty`).
- Empty state when `collections.length === 0`: clear message explaining that created or shared collections will appear here.
- Top bar:
  - Visible counter: `<visibleCount> of <draft.length> collections shown in tabs`.
  - `Show All` and `Hide All` quick-action buttons.
- List rows (one per collection in current draft order):
  - Collection icon inside accent badge (`getAccentStyle(col.accentColor)` + `renderCollectionIcon(col.icon, 'w-4 h-4')`).
  - Collection name, scope pill (`Family: <familyName>` or `Personal`), and `<itemCount> items`.
  - Accessible reorder buttons:
    - `Move up` (`ChevronUp`, disabled on index `0`, `aria-label="Move <name> up"`).
    - `Move down` (`ChevronDown`, disabled on last index, `aria-label="Move <name> down"`).
  - Accessible toggle switch:
    - `<button type="button" role="switch" aria-checked={row.showInTabs} aria-label="Show <name> in navigation tabs">` styled in `bg-stone-900` (on) / `bg-stone-200` (off).
- Inline error banner if save fails (keeps draft intact for retry).
- Bottom footer:
  - `Save Tab Settings` button (disabled when `!isDirty || saving`, with `Loader2` / `Save` icon).
  - Sends `PUT /api/preferences/tabs` with `{ tabs: draft.map((row, idx) => ({ collectionId: row.collection.id, showInTabs: row.showInTabs, sortOrder: idx })) }`.
  - On success: awaits `onSaved()`, resets `isDirty` to `false`, and calls `onNotify('Navigation tab settings saved.')`.

### 7.2 `src/components/SettingsPage.tsx` (MODIFY)

- Extend exported type:
  ```ts
  export type SettingsTab = 'account' | 'tabs' | 'families' | 'guests' | 'admin';
  ```
- Add `'tabs'` entry to `SETTINGS_TAB_META`:
  ```ts
  tabs: {
    title: 'Navigation Tabs',
    subtitle: 'Choose which collections appear in the desktop top bar and mobile bottom bar, and customize their order.',
  },
  ```
- Extend `SettingsPageProps` with optional `onCollectionsChanged?: () => Promise<void> | void;`.
- Add `Navigation Tabs` item to `navItems` immediately after `'account'`:
  - Icon: `PanelTop` (`lucide-react`, `w-4 h-4 shrink-0 text-amber-700`).
  - Badge: `collections.filter((c) => c.showInTabs !== false).length` (`badgeTone: 'stone'`).
- Render `<TabPreferencesPanel collections={collections} onSaved={onCollectionsChanged ?? onFamiliesChanged} onNotify={onNotify} />` inside the white section card when `effectiveTab === 'tabs'`.

### 7.3 `src/components/Navbar.tsx` (MODIFY)

- Extend `NavbarProps`:
  ```ts
  interface NavbarProps {
    principal: AuthPrincipal;
    tabCollections?: CollectionSummary[];
    activeCollectionId?: string | null;
    activeCollectionName?: string | null;
    activeSettingsTab?: SettingsTab | null;
    pendingUsersCount?: number;
    onGoHome: () => void;
    onSelectCollection?: (id: string) => void;
    onOpenSettings?: (tab?: SettingsTab) => void;
    onPromptSignUp?: () => void;
    onLogout: () => void;
  }
  ```
- **Desktop (`hidden md:flex`) Centered Quick-Switch Tabs** (rendered when `tabCollections && tabCollections.length > 0`):
  - `<nav aria-label="Collection quick-switch tabs" className="hidden md:flex items-center gap-1 p-1 rounded-2xl bg-stone-100/90 border border-stone-200/80 overflow-x-auto no-scrollbar max-w-full min-w-0">`
  - Each tab button:
    - `onClick={() => onSelectCollection?.(col.id)}`
    - `aria-current={isActive ? 'page' : undefined}` (where `isActive = !isOnSettings && activeCollectionId === col.id`)
    - Renders `renderCollectionIcon(col.icon, 'w-3.5 h-3.5 shrink-0')`, truncated name (`max-w-[140px] truncate`), and item count badge (`col.itemCount`).
    - Active style: `bg-stone-900 text-white shadow-xs` with warm amber/light count badge (`bg-white/15 text-amber-200`).
    - Inactive style: `text-stone-600 hover:text-stone-900 hover:bg-white/80` with count badge (`bg-stone-200/80 text-stone-600`).
- **Mobile (`< md`) Top Bar**:
  - Stays uncluttered (Brand + active collection breadcrumb or Settings breadcrumb + user/guest pill), because tabs render in `MobileBottomNav`.
- On desktop when `activeCollectionId` is already highlighted inside `tabCollections` (and `!isOnSettings`), hide the duplicate `> Collection Name` breadcrumb with `md:hidden` so the desktop header stays spacious; still show the breadcrumb on desktop if viewing a collection that is hidden from tabs or when on Settings.

### 7.4 `src/components/MobileBottomNav.tsx` (NEW)

#### Props Interface
```ts
export interface MobileBottomNavProps {
  principal: AuthPrincipal;
  tabCollections: CollectionSummary[];
  activeCollectionId: string | null;
  activeSettingsTab: SettingsTab | null;
  pendingUsersCount?: number;
  onGoHome: () => void;
  onSelectCollection: (id: string) => void;
  onOpenSettings: (tab?: SettingsTab) => void;
}
```

#### Layout & Accessibility Requirements
- Mobile-only fixed bottom navigation bar:
  `md:hidden fixed bottom-0 inset-x-0 z-30 bg-[#FAF9F6]/95 backdrop-blur-md border-t border-stone-200/90 pb-[env(safe-area-inset-bottom)]`
- Inner `<nav aria-label="Mobile navigation" className="flex items-stretch h-16 px-1.5 overflow-x-auto no-scrollbar">`:
  1. **Home** button (always first): active when `!activeCollectionId && !activeSettingsTab`. Uses `Home` icon + `"Home"` label.
  2. **Visible Collection Tabs** (`tabCollections`): each active when `!activeSettingsTab && activeCollectionId === col.id`. Uses `renderCollectionIcon(col.icon, 'w-4 h-4')` + short truncated label (`col.name`).
  3. **Settings** button (only when `principal.type === 'user'`): active when `Boolean(activeSettingsTab)`. Uses `Settings` icon + `"Settings"` label, plus amber indicator dot/badge when `principal.isAdmin && pendingUsersCount > 0`.
- Each tab item maintains a minimum tap target width (`min-w-[64px] flex-1 max-w-[120px] shrink-0`) so 5+ collections scroll smoothly horizontally without wrapping or clipping.
- Active state uses pill icon container (`bg-stone-900 text-amber-300 rounded-full px-3 py-1`) and bold `text-stone-900` label; inactive uses `text-stone-500`.

### 7.5 `src/App.tsx` (MODIFY)

1. Import `sortCollectionsForTabs` from `./lib/statusProgress` and `MobileBottomNav` from `./components/MobileBottomNav`.
2. Compute `visibleTabCollections` via `useMemo`:
   ```ts
   const visibleTabCollections = useMemo(
     () => sortCollectionsForTabs(collections).filter((c) => c.showInTabs !== false),
     [collections]
   );
   ```
3. Add `handleSelectCollection`:
   ```ts
   const handleSelectCollection = useCallback((id: string) => {
     setSettingsTab(null);
     setActiveCollectionId(id);
   }, []);
   ```
4. Pass `tabCollections={visibleTabCollections}`, `activeCollectionId={isOnSettings ? null : activeCollectionId}`, and `onSelectCollection={handleSelectCollection}` to `<Navbar>`.
5. Pass `onCollectionsChanged={refreshProfileAndCollections}` to `<SettingsPage>`.
6. Pass `currentUserId={principal.id}` and `onItemCountChanged={refreshProfileAndCollections}` to `<CollectionWorkspace>`.
7. Render `<MobileBottomNav>` inside the authenticated app shell.
8. Add mobile bottom clearance:
   - Authenticated root container: `min-h-screen bg-[#FAF9F6] text-stone-900 pb-20 md:pb-0`.
   - Toast wrapper when authenticated: `fixed bottom-20 md:bottom-5 right-4 sm:right-5 z-50 max-w-sm` (never obscured by `MobileBottomNav` on mobile).

---

## 8. Security & Privacy Invariants

1. **Guest Read-Only Enforcement:** `PUT /api/preferences/tabs` is guarded by both global `enforceGuestReadOnly` and route-level `requireUser`, returning HTTP `403` for Guest sessions and HTTP `401` for unauthenticated requests.
2. **Guest Status Privacy & Search-Oracle Protection:**
   - `GET /api/collections/:id/items` **MUST omit** `statusOverview` completely when `principal.type === 'guest'`.
   - `GET /api/collections` for Guests keeps `statusTrackingEnabled: false`, `statusTrackerName: ''`, `canEdit: false`, and returns static `showInTabs: true`, `tabSortOrder: null`.
   - `StatusProgressDashboard` never renders for Guests.
3. **Cross-Tenant Authorization on Tab Preferences:**
   - `PUT /api/preferences/tabs` verifies every submitted `collectionId` belongs to the authenticated user (owned by `userId` or belonging to a family in `family_members` for `userId`), rejecting unauthorized or foreign UUIDs with HTTP `403`.
4. **Input Validation & Bounds:**
   - Reject non-array payloads, arrays > 200 items, duplicate `collectionId`s, non-UUID IDs, non-boolean `showInTabs`, and invalid/negative `sortOrder` with HTTP `400`.
5. **No XSS / Safe Image Rendering:**
   - All covers inside `StatusProgressDashboard` render through `<CoverImage>` (which enforces `referrerPolicy="no-referrer"` and uses server-cached local WebP first with safe fallback).
6. **Transactional Integrity:**
   - `PUT /api/preferences/tabs` runs inside `withTransaction`, pruning stale rows and upserting atomically.

---

## 9. Edge Cases

1. **2-Label Collections (e.g., Vinyls `'Unplayed'` / `'Spun'`):** `inProgressLabel` resolves to `null`; dashboard renders 2 metric tiles (`Spun`, `Unplayed`), the completion progress bar, and quick-select pills, and cleanly hides the "Currently In Progress" strip.
2. **4+ Label Collections (e.g., `'Not Read'`, `'Reading'`, `'On Hold'`, `'Finished'`):** Top 3 metric tiles represent Completed, In Progress (`Reading`), and Backlog (`Not Read`), while `'On Hold'` still appears in Quick-Select Filter Pills with its accurate unfiltered count.
3. **Empty Collection (0 items):** Progress bar displays `0 / 0 items (0%)` with `0%` width (never `NaN%`); metric tiles show `0`; Currently In Progress strip stays hidden.
4. **Newly Created or Newly Shared Family Collection:** Has no row in `user_collection_tab_prefs` yet → `GET /api/collections` returns `showInTabs: true, tabSortOrder: null` → automatically visible in tabs, sorted after explicitly ordered tabs via `sortCollectionsForTabs`.
5. **Collection Deleted or User Leaves Family:** `ON DELETE CASCADE` deletes tab prefs on collection/user deletion; `PUT /api/preferences/tabs` also prunes stale rows for collections the user can no longer access.
6. **All Collections Hidden from Tabs:** Desktop `Navbar` hides the centered tab container gracefully; `MobileBottomNav` still displays `Home` and `Settings` so navigation is never stranded.
7. **Active Filter + Quick Finish:** Clicking `Finish` on a Currently Reading card while viewing a filtered list (e.g., filtered to `Reading`) immediately updates `statusOverview` counts, removes the item from Currently Reading and the filtered list, and increments `Finished`.
8. **Shared Collection Member Switching:** Default selected member is `currentUserId` when present in `trackedMembers`, otherwise first tracked member. Switching member updates counts, progress bar, Currently In Progress cards, and (if a status filter is active) the item list.
9. **Local Guest Mode:** Works seamlessly with `statusOverview` in `CollectionWorkspace` and tabs in `Navbar` / `MobileBottomNav`; `localGuestStore` handles `PUT /api/preferences/tabs` in `localStorage`.

---

## 10. Testable Acceptance Criteria

### Automated Checks (Slice A + Full Verification)
1. **`npm run lint`** passes with zero TypeScript errors (`"strict": true`).
2. **`npm test`** passes including:
   - `tests/unit/statusProgress.test.ts`:
     - `resolveStatusRoles` resolves `'Not Read'/'Reading'/'Finished'`, `'Not Read'/'Reading Now'/'Finished'`, `'To Watch'/'Watching'/'Watched'`, 2-label `'Unplayed'/'Spun'` (`inProgressLabel === null`), 4-label collections (`'On Hold'` preserved outside in-progress), and custom collections without `tracksCompletionDate`.
     - `buildStatusOverview` computes exact unfiltered per-member counts, defaults unset statuses to default label, orders `inProgressItems` by status `updatedAt DESC`, and enforces `maxInProgressPerMember` cap.
     - `sortCollectionsForTabs` places saved `tabSortOrder ASC` items before unsaved (`null`/`undefined`) items while preserving relative order.
     - `getSecondarySubtitle` prefers `author` / `artist_or_band` / `publisher` / `genre` / `group` and falls back to first visible non-title text field.
   - `tests/unit/localGuestStore.test.ts`:
     - `queryLocalItems` returns accurate unfiltered `statusOverview` even when filtered by `statusLabelId`.
     - `PUT /api/preferences/tabs` via `handleLocalGuestRequest` persists `showInTabs` and `sortOrder`, reflects them in `listLocalCollectionSummaries()`, and rejects unknown collection IDs with `403`.
3. **`npm run build`** succeeds cleanly (both Vite client bundle and `dist/server.cjs`).
4. **PostgreSQL Integration Suite** (`TEST_DATABASE_URL=... node --test 'tests/integration/api.integration.mjs'`):
   - Migration `003_user_navigation_tabs.sql` applies cleanly on fresh database.
   - `GET /api/collections` returns `showInTabs: true` and `tabSortOrder: null` by default.
   - `PUT /api/preferences/tabs` persists custom ordering and hidden state per user; subsequent `GET /api/collections` reflects saved preferences while another family member's defaults remain unaffected.
   - `PUT /api/preferences/tabs` returns `403` for unauthorized/other-user collection IDs, `400` for invalid payloads, and `403` for Guest sessions.
   - `GET /api/collections/:id/items` returns accurate unfiltered `statusOverview` for registered users (even when `statusLabelId` filter is active, with accurate per-member counts and `inProgressItems`), and **omits** `statusOverview` for Guest sessions.

### End-to-End UI Verification
5. **Desktop (`>= 1280px`):**
   - Books Library displays Progress Hero Card (member badge, switcher for shared collections, 3 metric tiles, completion progress bar), Currently Reading cards, and Quick-Select Filter Pills (`All`, `Not Read`, `Reading`/`Reading Now`, `Finished`) with unfiltered counts.
   - Clicking **`Finish`** on a Currently Reading card marks it Finished with today's date, removes it from Currently Reading, increments Finished, and advances the progress bar.
   - Top `Navbar` shows enabled collection tabs with icons and item counts; clicking switches collections in one click.
   - **Settings → Navigation Tabs** lets users toggle visibility and reorder tabs; saving persists across full page reload.
6. **Mobile (`~390×844`):**
   - Top navbar stays uncluttered; fixed `MobileBottomNav` renders at the bottom with `Home`, visible collection tabs, and `Settings`.
   - Page content and toasts remain unobstructed above the bottom bar; Progress Dashboard stacks cleanly (3-column stat tiles, 1-column Currently Reading cards).
