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

---

## 11. Follow-Up Enhancement: Intuitive Tab Position Reordering (`feat/tab-position-reordering`)

**Status:** Approved for Implementation  
**Database / Backend Changes:** None — existing `user_collection_tab_prefs.sort_order`, `GET /api/collections`, `PUT /api/preferences/tabs`, and `localGuestStore` already persist and serve tab order per user.

### 11.1 Problem Statement & Goals

In the initial Navigation Tabs panel, reordering relied solely on subtle `ChevronUp` / `ChevronDown` buttons without position indicators, drag-and-drop handles, or live preview, and changes did not appear in the top/bottom navigation bars until clicking `Save Tab Settings`.

This follow-up upgrades **Settings → Navigation Tabs** so reordering (e.g., **1. Books Library → 2. Vinyl Records → 3. Board Games**) is unmistakable, fast on both desktop and mobile, and synced immediately:

1. **Pure immutable `reorderList` helper** in `src/lib/statusProgress.ts` with thorough unit tests.
2. **Live Tab Bar Preview** at the top of `TabPreferencesPanel` showing the exact left-to-right visible tab order with 1-based position badges, icons, names, and item counts.
3. **Drag-and-Drop Reordering** via a prominent `GripVertical` drag handle on every row supporting **both desktop mouse HTML5 drag-and-drop AND mobile touch pointer dragging** with drop-target visual highlighting.
4. **Direct Position Picker (`#1`, `#2`, `#3`, …)** `<select>` dropdown on every row to jump any collection straight to any slot in one click/tap.
5. **Higher-Contrast `ArrowUp` / `ArrowDown` Buttons** with clear borders and explicit `aria-label`s.
6. **Serialized Instant Auto-Save & Optimistic Live Sync** updating `Navbar` and `MobileBottomNav` immediately with zero latency, coalescing rapid interactions into a single in-flight queue (`PUT /api/preferences/tabs`), and offering an inline error banner + `Retry Save` button without losing the user's reordered draft on failure.

### 11.2 Strictly Non-Overlapping Parallel File Ownership Slices

| Slice | Owner Role | Exact Files (Modify Only) |
| --- | --- | --- |
| **Slice 1** | Shared Pure Reorder Helper & Unit Tests | `src/lib/statusProgress.ts`<br>`tests/unit/statusProgress.test.ts` |
| **Slice 2** | Navigation Tabs UI & Live Optimistic Sync | `src/components/TabPreferencesPanel.tsx`<br>`src/components/SettingsPage.tsx`<br>`src/App.tsx` |

> **Coordination Rule:** Slice 2 imports `reorderList` from `../lib/statusProgress` using the exact exported signature frozen in Section 11.3 below. No other files may be modified.

### 11.3 Slice 1 — Shared Pure Helper & Unit Tests

#### `src/lib/statusProgress.ts` (MODIFY)

Add and export the following strictly browser- and server-safe generic helper:

```ts
export function reorderList<T>(
  items: readonly T[],
  fromIndex: number,
  toIndex: number
): T[] {
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}
```

- Always returns a new shallow-copied array; **never** mutates `items`.
- Treats negative indices, indices `>= items.length`, `NaN`, `Infinity`, non-integers (e.g., `1.5`), empty lists, and `fromIndex === toIndex` as safe no-ops returning `[...items]`.

#### `tests/unit/statusProgress.test.ts` (MODIFY)

Add a `describe('reorderList', ...)` suite covering:
1. Moving last item to first position (`['Board Games', 'Vinyl Records', 'Books Library']` → `reorderList(list, 2, 0)` → `['Books Library', 'Board Games', 'Vinyl Records']`, then `reorderList(step1, 2, 1)` → `['Books Library', 'Vinyl Records', 'Board Games']`).
2. Moving first item to last position (`reorderList(['A', 'B', 'C'], 0, 2)` → `['B', 'C', 'A']`).
3. Adjacent moves up (`1 → 0`) and down (`1 → 2`).
4. No-ops returning equal elements in a new array reference (`assert.notEqual(res, input)`) on identical indices, negative indices, out-of-bounds indices, non-integer indices (`0.5`), `NaN`, `Infinity`, and empty arrays.
5. Explicit verification that the input array is never mutated.

### 11.4 Slice 2 — Upgraded `TabPreferencesPanel`, `SettingsPage`, and `App` Wiring

#### A. `src/components/TabPreferencesPanel.tsx` (MODIFY)

##### Updated Props Interface
```ts
export interface TabPreferencesPanelProps {
  collections: CollectionSummary[];
  onOptimisticChange?: (tabs: TabPreferenceInput[]) => void;
  onSaved: () => Promise<void> | void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}
```

##### 1. Live Tab Bar Preview
- Rendered directly below the top counter / `Show All` / `Hide All` header bar (and above the reorderable list).
- Container: warm editorial parchment surface (`p-3.5 rounded-2xl bg-[#FAF9F6] border border-stone-200/80 space-y-2`).
- Header row: uppercase muted label `"Tab Bar Preview"` on the left, subtle caption `"Left-to-right order"` on the right.
- When `visibleRows.length === 0`: displays a concise muted note (`"All collections are hidden from quick-switch tabs. Toggle any collection below to pin it."`).
- When `visibleRows.length > 0`: renders an accessible `<div aria-label="Tab bar order preview" className="flex flex-wrap items-center gap-1.5">` listing every visible collection in exact draft order, each pill showing:
  - 1-based position badge (`1`, `2`, `3`, …) styled in `bg-stone-900 text-amber-300 text-[10px] font-bold w-4 h-4 rounded-full inline-flex items-center justify-center shrink-0`
  - Collection icon (`renderCollectionIcon(col.icon, 'w-3.5 h-3.5 shrink-0')`)
  - Truncated collection name (`max-w-[140px] truncate`)
  - Compact item count badge (`col.itemCount`)

##### 2. Drag-and-Drop Reordering (Desktop Mouse HTML5 + Mobile Touch Pointer)
- Track `draggedIndex: number | null` and `dragOverIndex: number | null` state (plus `ulRef = useRef<HTMLUListElement | null>(null)` and `touchDragStartRef` / `touchDragOverRef` refs for pointer tracking).
- Each `<li>` row carries `data-tab-row-index={idx}`.
- **Desktop Mouse HTML5 Drag-and-Drop**:
  - `draggable={draft.length > 1}` on each `<li>`.
  - `onDragStart`: if `e.target instanceof HTMLElement && e.target.closest('button, select, option, input')`, call `e.preventDefault()` and return so native interactive controls are never hijacked; otherwise set `draggedIndex(idx)`, `dragOverIndex(idx)`, `e.dataTransfer.effectAllowed = 'move'`, `e.dataTransfer.setData('text/plain', String(idx))`.
  - `onDragOver`: `e.preventDefault(); e.dataTransfer.dropEffect = 'move';` and set `dragOverIndex(idx)`.
  - `onDrop`: `e.preventDefault();` if `draggedIndex !== null && draggedIndex !== idx`, call `commitReorder(draggedIndex, idx)`; always clear drag state.
  - `onDragEnd`: clear drag state (`draggedIndex = null`, `dragOverIndex = null`).
- **Mobile Touch Pointer Dragging (on the `GripVertical` drag handle only, preserving vertical page scrolling elsewhere on the row)**:
  - Drag handle element (`<div ... aria-label={`Drag to reorder ${col.name}`} title="Drag to reorder">`) has `touch-none select-none cursor-grab active:cursor-grabbing`.
  - `onPointerDown`: only handle when `draft.length > 1 && (e.pointerType === 'touch' || e.pointerType === 'pen')` (leaving desktop mouse to native HTML5 drag-and-drop). Call `e.preventDefault()`, capture pointer via `e.currentTarget.setPointerCapture(e.pointerId)`, and initialize `touchDragStartRef.current = idx`, `touchDragOverRef.current = idx`, `setDraggedIndex(idx)`, `setDragOverIndex(idx)`.
  - `onPointerMove`: when `touchDragStartRef.current !== null` and `ulRef.current` exists, inspect all `[data-tab-row-index]` row elements' `getBoundingClientRect()`, determine the target row index matching `e.clientY` (clamped between `0` and `draft.length - 1`), and update `touchDragOverRef.current` and `setDragOverIndex(targetIdx)`.
  - `onPointerUp`: release pointer capture safely, commit `commitReorder(fromIdx, toIdx)` if `fromIdx !== toIdx`, and reset refs & drag state.
  - `onPointerCancel`: release pointer capture safely and reset refs & drag state without reordering.
- **Drop-Target Visual Feedback**:
  - Source row being dragged (`draggedIndex === idx`): `opacity-60 border-stone-400 bg-stone-50`.
  - Hovered drop target (`dragOverIndex === idx && draggedIndex !== null && draggedIndex !== idx`): `ring-2 ring-amber-400 border-amber-400 bg-amber-50/40`.

##### 3. Direct Position `<select>` Dropdown & High-Contrast `ArrowUp` / `ArrowDown` Controls
- **Left side of every row**:
  1. Prominent `GripVertical` drag handle (`w-4 h-4`, `p-1.5 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100`).
  2. Direct position picker `<select>`:
     - `aria-label={`Position for ${col.name}`}`
     - `value={idx}`
     - `onChange={(e) => commitReorder(idx, Number(e.target.value))}`
     - Options: `draft.map((_, posIdx) => <option key={posIdx} value={posIdx}>#{posIdx + 1}</option>)`
     - Styled clearly: `px-2 py-1.5 rounded-xl border border-stone-300 bg-stone-50 hover:bg-white text-xs font-bold text-stone-800 focus:outline-none focus:ring-2 focus:ring-stone-900/15 cursor-pointer shrink-0`.
  3. Collection icon accent tile (`w-9 h-9 rounded-xl`), collection name, Family/Personal badge, item count, and a subtle `"Hidden"` badge (`bg-stone-200/80 text-stone-600`) when `!showInTabs`.
- **Right side of every row**:
  1. Higher-contrast **Move Up** and **Move Down** buttons using `ArrowUp` and `ArrowDown` icons from `lucide-react`:
     - Clear border & contrast: `bg-white border border-stone-300 text-stone-700 hover:text-stone-950 hover:bg-stone-100 hover:border-stone-400 disabled:opacity-30`.
     - Explicit `aria-label={`Move ${col.name} up`}` (disabled when `idx === 0`) and `aria-label={`Move ${col.name} down`}` (disabled when `idx === draft.length - 1`).
     - Notice: buttons are **NOT** disabled during background auto-save so rapid consecutive clicks are never blocked.
  2. Accessible visibility toggle switch (`role="switch"`, `aria-checked={showInTabs}`, `aria-label={`Show ${col.name} in navigation tabs`}`, also **NOT** disabled during auto-save).

##### 4. Serialized Instant Auto-Save Queue & Error Retry
- Remove the manual `Save Tab Settings` button; every reorder, position pick, visibility toggle, `Show All`, or `Hide All` action goes through a single helper `commitDraft(nextDraft)`:
  1. Computes `payload: TabPreferenceInput[] = nextDraft.map((row, idx) => ({ collectionId: row.collection.id, showInTabs: row.showInTabs, sortOrder: idx }))`.
  2. Updates local state immediately: `setDraft(nextDraft)` and `setError(null)`.
  3. Invokes `onOptimisticChange?.(payload)` immediately so `Navbar`, `MobileBottomNav`, and the `SettingsPage` sidebar badge update with zero latency.
  4. Increments `saveVersionRef.current += 1`, stores `latestQueuedPayloadRef.current = payload`, and kicks off `void flushSaveQueue()`.
- **`flushSaveQueue()` serialization guarantees**:
  - Uses `isSavingRef` guard so at most **one** `PUT /api/preferences/tabs` request is in flight at any instant.
  - Loops `while (latestQueuedPayloadRef.current !== null)`: pops the latest queued payload, sends `PUT /api/preferences/tabs`, and coalesces any intermediate interactions that occurred while the prior request was in flight so out-of-order HTTP responses can **never** overwrite newer user order.
  - Guards all React state updates (`setSaveStatus`, `setError`) behind `isMountedRef.current` so immediately navigating away to a collection tab after reordering completes the in-flight save cleanly without unmount warnings.
  - On success when no newer payload is queued (`latestQueuedPayloadRef.current === null && saveVersionRef.current === versionAtDispatch`): sets `saveStatus('saved')`, clears `lastFailedPayloadRef.current = null`, and awaits `onSaved()` for server reconciliation.
  - On failure: stores `lastFailedPayloadRef.current = payloadToSave`; if a newer payload was already queued in the meantime, continues the loop to persist the newer payload; otherwise keeps the user's reordered `draft` intact, sets `saveStatus('error')` and `error` message, and calls `onNotify(message, 'error')`.
- **Prop synchronization (`useEffect` on `[collections]`)**:
  - Whenever an auto-save is in flight, queued, or in an error state (`isSavingRef.current || latestQueuedPayloadRef.current !== null || lastFailedPayloadRef.current !== null`), **preserve** the user's local `draft` order and `showInTabs` values (only refreshing collection metadata, dropping deleted collections, and appending newly added ones).
  - When idle and no error is pending, rebuild draft via `buildInitialDraft(collections)`.
- **Inline Error Banner & Footer Sync Status**:
  - Inline `role="alert"` error banner displays the error message alongside a **`Retry Save`** button (`RefreshCw` icon) that re-enqueues the current draft payload via `flushSaveQueue()` without losing the user's order.
  - Footer status row shows:
    - `saving`: `<Loader2 className="w-3.5 h-3.5 animate-spin text-stone-600" />` + `Saving...`
    - `saved`: `<CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />` + `All changes saved`
    - `error`: `<AlertCircle className="w-3.5 h-3.5 text-rose-600" />` + `Save failed — your order is preserved locally.` + **`Retry Save`** button
    - `idle`: `Changes save automatically and sync across desktop & mobile.`

#### B. `src/components/SettingsPage.tsx` (MODIFY)

1. Import `TabPreferenceInput` from `../types`.
2. Update `SETTINGS_TAB_META.tabs.subtitle` to:
   ```ts
   subtitle:
     'Choose which collections appear in your desktop top bar and mobile bottom bar, and drag or pick positions to reorder them.',
   ```
3. Extend `SettingsPageProps` with:
   ```ts
   onTabPreferencesOptimisticChange?: (tabs: TabPreferenceInput[]) => void;
   ```
4. Forward `onOptimisticChange={onTabPreferencesOptimisticChange}` to `<TabPreferencesPanel>` inside the `effectiveTab === 'tabs'` block.

#### C. `src/App.tsx` (MODIFY)

1. Import `TabPreferenceInput` from `./types`.
2. Define memoized `handleOptimisticTabPreferences`:
   ```ts
   const handleOptimisticTabPreferences = useCallback((tabs: TabPreferenceInput[]) => {
     const prefMap = new Map(tabs.map((t) => [t.collectionId, t]));
     setCollections((prev) =>
       prev.map((col) => {
         const pref = prefMap.get(col.id);
         if (!pref) return col;
         return {
           ...col,
           showInTabs: pref.showInTabs,
           tabSortOrder: pref.sortOrder,
         };
       })
     );
   }, []);
   ```
3. Pass `onTabPreferencesOptimisticChange={handleOptimisticTabPreferences}` to `<SettingsPage>` while keeping `onCollectionsChanged={refreshProfileAndCollections}` for post-save reconciliation.

### 11.5 Security & Privacy Invariants (Follow-Up)

- `PUT /api/preferences/tabs` authorization, validation, and Guest read-only (`403`) enforcement remain completely unchanged.
- `SettingsPage` / `TabPreferencesPanel` continues to render only for authenticated `principal.type === 'user'` sessions.
- Optimistic state updates in `App.tsx` only modify `showInTabs` and `tabSortOrder` on already-authorized `collections` held in client state and reconcile with the server response on save completion.

### 11.6 Testable Acceptance Criteria (Follow-Up)

1. **`npm run lint`** passes with zero TypeScript errors (`strict: true`).
2. **`npm test`** passes including all new `reorderList` unit tests in `tests/unit/statusProgress.test.ts` (last→first, first→last, adjacent moves, out-of-bounds/negative/non-integer/NaN no-ops, immutability).
3. **`npm run build`** succeeds cleanly.
4. **PostgreSQL Integration Suite** (`TEST_DATABASE_URL=... node --test 'tests/integration/api.integration.mjs'`) passes with zero regressions.
5. **Desktop Browser Verification (`>= 1280px`)**:
   - `Settings → Navigation Tabs` displays the **Tab Bar Preview** strip above the collection list, and every row shows a `GripVertical` drag handle, `#1`/`#2`/`#3` position `<select>`, high-contrast `ArrowUp`/`ArrowDown` buttons, and visibility switch.
   - Changing a collection's position via dropdown (`Books Library` → `#1`), drag-and-drop, or `ArrowUp`/`ArrowDown` immediately updates **both** the **Tab Bar Preview** and the live top **`Navbar`** tabs with zero extra Save click, displays `All changes saved`, and persists across full page reload.
   - Rapid consecutive clicks coalesce cleanly without out-of-order reversion.
   - Simulating a failed `PUT /api/preferences/tabs` displays the inline error banner + `Retry Save` button while keeping the user's reordered draft intact; clicking `Retry Save` succeeds and clears the error.
6. **Mobile Browser Verification (`~390×844`)**:
   - `Settings → Navigation Tabs` renders cleanly without horizontal overflow; touch-friendly drag handle, position dropdown, arrow buttons, and toggle switches work smoothly, and the fixed `MobileBottomNav` immediately reflects the updated tab order.

---

## 12. Workspace Toolbar Cleanup, Script-Aware Default Sorting, Navbar `Add Item` & Settings Collections Panel (`feat/workspace-ux-and-script-sorting`)

**Status:** Approved for Implementation  
**Database Migrations:** None required.

### 12.1 Problem Statement & Goals

Streamline the collection workspace and top navigation chrome across five coordinated UX and data-ordering improvements:

1. **Script-Aware Default Sorting (`src/lib/sorting.ts`, `src/server/items.ts`, `src/lib/localGuestStore.ts`)**:
   - Default sort order per collection (when `sortBy` is omitted):
     1. `Author` (`asc`) when present (e.g., Books Library),
     2. `Artist or Band` / `Brand` (`asc`) when present (e.g., Vinyl Records),
     3. Primary Title (`name` → `album_title` → first `text` field, `asc`),
     4. Fallback `createdAt` (`desc`).
   - Deterministic script-priority collation for text sorting and facet dropdown options: **Numbers (`0–9`) → Cyrillic (`А–Я`, `Ё`, Belarusian/Ukrainian Cyrillic) → Latin (`A–Z`, accented Latin) → Other scripts → Pure symbols**, with empty values always last in both `asc` and `desc`, secondary ascending primary-title tie-breaker for non-title sorts, and `createdAt DESC` final deterministic tie-breaker.
2. **Compact Toolbar & Collapsible Filters (`src/components/CollectionWorkspace.tsx`)**:
   - Consolidate search, sort (`<select>` + `ASC`/`DESC`), collapsible **`Filters`** toggle button (with active non-search filter count badge), Grid/List toggle, and compact item count pill onto a single toolbar row.
   - Collapse all dynamic field filter dropdowns and member/status filter dropdowns by default (`filtersOpen = false`); clicking **`Filters`** expands or collapses the drawer underneath.
   - Zero-waterfall initial load: omit `sortBy`/`sortDir` query params until the user overrides sort so `GET /api/collections/:id/items` and `GET /api/collections/:id` run in parallel and return identically sorted data on first render.
3. **Top Navbar `+ Add Item` & Simplified Settings Header (`src/components/Navbar.tsx`)**:
   - Remove the `Home / Settings /` breadcrumb prefix when Settings is open; render only a subtle vertical divider (`h-5 w-px bg-stone-200`) and the active Settings tab title (e.g., `Account & Security`, `Collections`, `Navigation Tabs`).
   - Add a **`+ Add Item`** (`+ Add` on `< sm`) button in the top `Navbar` right beside the user profile pill whenever an editable collection is open (hidden on Home, Settings, and for read-only Guests).
4. **Move `Customize Structure` & `Export CSV` to `Settings → Collections` (`src/components/CollectionsManagementPanel.tsx`, `src/components/SettingsPage.tsx`, `src/App.tsx`)**:
   - Add a dedicated **`Collections`** tab in `SettingsPage` (directly below `Account & Security`) listing accessible collections with **`Customize Structure`** (loads `CollectionDetail` via `GET /api/collections/:id` → opens `CollectionBuilderModal`), **`Export CSV`**, and **`+ New Collection`**.
   - Remove `Export CSV`, `Customize Structure`, and `Add Item` from the `CollectionWorkspace` header for registered users (keeping `Export CSV` and `Customize Structure` in `CollectionWorkspace` header ONLY when `showHeaderManageActions === true` for Local Guest Mode, and keeping `Add First Item` inside the empty-collection CTA card).

### 12.2 Strictly Non-Overlapping Parallel File Ownership Slices

| Slice | Owner Role | Exact Files (Create / Modify) |
| --- | --- | --- |
| **Slice 1** | Shared Script-Aware Sorting, Backend, Local Guest Store & Tests | `src/lib/sorting.ts` (NEW)<br>`src/server/items.ts` (MODIFY)<br>`src/lib/localGuestStore.ts` (MODIFY)<br>`tests/unit/sorting.test.ts` (NEW)<br>`tests/integration/api.integration.mjs` (MODIFY) |
| **Slice 2** | CollectionWorkspace Collapsible Filters, Header Cleanup & Default Sort | `src/components/CollectionWorkspace.tsx` (MODIFY) |
| **Slice 3** | Navbar, Settings Collections Panel & App Wiring | `src/components/CollectionsManagementPanel.tsx` (NEW)<br>`src/components/SettingsPage.tsx` (MODIFY)<br>`src/components/Navbar.tsx` (MODIFY)<br>`src/App.tsx` (MODIFY) |

> **Coordination Rule:** Slice 2 imports `getDefaultSortForCollection` from `../lib/sorting` (exact signature frozen in Section 12.3). Cross-slice `CollectionWorkspaceProps` are frozen in Section 12.4 so Slice 2 and Slice 3 compile and integrate cleanly with zero overlap.

### 12.3 Slice 1 — Shared Sorting Module, Backend, Local Guest Store & Tests

#### A. `src/lib/sorting.ts` (NEW)

Must be **strictly browser- and server-safe** (zero Node.js built-ins, zero DOM/window globals, zero Express imports).

##### Exported Types & Signatures
```ts
import type { CollectionField, CollectionItem, FieldType } from '../types';

export interface DefaultSortConfig {
  sortBy: string;
  sortDir: 'asc' | 'desc';
}

export type SortableFieldMeta = Pick<
  CollectionField,
  'fieldKey' | 'catalogKey' | 'label' | 'fieldType'
>;

export function getScriptSortGroup(value: string): number;

export function compareTextWithScriptOrder(a: string, b: string): number;

export function getDefaultSortForCollection(
  fields: readonly SortableFieldMeta[]
): DefaultSortConfig;

export function compareFieldValuesWithDirection(
  aVal: unknown,
  bVal: unknown,
  fieldType: FieldType | string,
  sortDir: 'asc' | 'desc'
): number;

export function sortCollectionItems<
  T extends Pick<CollectionItem, 'id' | 'data' | 'createdAt' | 'updatedAt'>
>(
  items: readonly T[],
  visibleFields: readonly SortableFieldMeta[],
  sortBy: string,
  sortDir: 'asc' | 'desc'
): T[];
```

##### Exact Rules & Semantics

1. **`getScriptSortGroup(value: string): number`**
   - Strip leading whitespace and non-letter/non-number characters: `const stripped = value.trim().replace(/^[^\p{L}\p{N}]+/u, '');`
   - Return:
     - `4` if `!stripped` (pure punctuation/symbols or blank)
     - `0` if `/^\p{N}/u.test(stripped)` (Numbers `0–9` and Unicode digits)
     - `1` if `/^\p{Script=Cyrillic}/u.test(stripped)` (Cyrillic: Russian `А–Я`/`Ё`, Belarusian/Ukrainian `І`, `Ї`, `Є`, `Ў`, etc.)
     - `2` if `/^\p{Script=Latin}/u.test(stripped)` (Latin: `A–Z`, accented Latin)
     - `3` otherwise (Other scripts: Greek, CJK, Arabic, Hebrew, etc.)

2. **`compareTextWithScriptOrder(a: string, b: string): number`**
   - `const sa = a.trim(); const sb = b.trim();`
   - `const groupA = getScriptSortGroup(sa); const groupB = getScriptSortGroup(sb);`
   - If `groupA !== groupB`, return `groupA - groupB`.
   - If `groupA === 4`, return `sa.localeCompare(sb, undefined, { numeric: true, sensitivity: 'base' })`.
   - Choose locale: `const locale = groupA === 1 ? 'ru' : groupA === 2 ? 'en' : undefined;`
   - Strip leading punctuation/quotes (`keyA = sa.replace(/^[^\p{L}\p{N}]+/u, '')`, `keyB = sb.replace(/^[^\p{L}\p{N}]+/u, '')`) so quoted titles like `«Метро 2033»` sort alphabetically under `М` (after `Адитя`, before `Том`) rather than before `А`.
   - Compare `const primary = keyA.localeCompare(keyB, locale, { numeric: true, sensitivity: 'base' });`
   - If `primary !== 0`, return `primary`; otherwise return `sa.localeCompare(sb, locale, { numeric: true, sensitivity: 'base' })`.

3. **`getDefaultSortForCollection(fields: readonly SortableFieldMeta[]): DefaultSortConfig`**
   - Restrict candidates to sortable fields: `const sortable = fields.filter((f) => f.fieldType !== 'image' && f.fieldType !== 'textarea');`
   - Priority order:
     1. Author: first field in `sortable` where `f.fieldKey === 'author' || f.catalogKey === 'author'` → `{ sortBy: f.fieldKey, sortDir: 'asc' }`.
     2. Artist / Band / Brand: first field in `sortable` where `f.fieldKey === 'artist_or_band' || f.catalogKey === 'artist_or_band' || /\b(artist|band|brand)\b/i.test(f.label)` → `{ sortBy: f.fieldKey, sortDir: 'asc' }`.
     3. Primary title: first field in `sortable` matching `f.fieldKey === 'name'`, else `f.fieldKey === 'album_title'`, else first `f.fieldType === 'text'` → `{ sortBy: f.fieldKey, sortDir: 'asc' }`.
     4. Fallback → `{ sortBy: 'createdAt', sortDir: 'desc' }`.

4. **`compareFieldValuesWithDirection(aVal, bVal, fieldType, sortDir)`**
   - Empty check: `const isEmpty = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');`
   - If `isEmpty(aVal) && isEmpty(bVal)` → return `0`.
   - If `isEmpty(aVal)` → return `1` (**always last**, regardless of `'asc'` or `'desc'`).
   - If `isEmpty(bVal)` → return `-1` (**always last**, regardless of `'asc'` or `'desc'`).
   - Compute ascending base comparison `cmp`:
     - `fieldType === 'number' || fieldType === 'currency'`: `const na = Number(aVal); const nb = Number(bVal);` if `Number.isFinite(na) && Number.isFinite(nb)`, `cmp = na - nb`; else `cmp = compareTextWithScriptOrder(String(aVal), String(bVal))`.
     - `fieldType === 'boolean'`: `cmp = Number(Boolean(aVal)) - Number(Boolean(bVal))`.
     - Otherwise (`text`, `textarea`, `select`, `date`, `url`): `cmp = compareTextWithScriptOrder(String(aVal), String(bVal))`.
   - Return `sortDir === 'asc' ? cmp : -cmp`.

5. **`sortCollectionItems(items, visibleFields, sortBy, sortDir)`**
   - Returns a new sorted array (never mutates `items`).
   - Build `fieldByKey = new Map(visibleFields.map((f) => [f.fieldKey, f]))`.
   - Resolve `primaryTitleField` strictly from `visibleFields`: `name` → `album_title` → first `fieldType === 'text'` (non-image).
   - `const dirMultiplier = sortDir === 'asc' ? 1 : -1;`
   - Comparator `(a, b)`:
     1. **Primary sort**:
        - `sortBy === 'createdAt'`: `a.createdAt.localeCompare(b.createdAt) * dirMultiplier`
        - `sortBy === 'updatedAt'`: `a.updatedAt.localeCompare(b.updatedAt) * dirMultiplier`
        - Else look up `field = fieldByKey.get(sortBy)`:
          - If `field && field.fieldType !== 'image'`: `compareFieldValuesWithDirection(a.data[sortBy], b.data[sortBy], field.fieldType, sortDir)`
          - Else (unknown or Guest-hidden `sortBy`): `a.createdAt.localeCompare(b.createdAt) * dirMultiplier`
     2. **Secondary tie-breaker** (when primary === `0`):
        - If `primaryTitleField && sortBy !== primaryTitleField.fieldKey`:
          - `compareFieldValuesWithDirection(a.data[primaryTitleField.fieldKey], b.data[primaryTitleField.fieldKey], primaryTitleField.fieldType, 'asc')`
     3. **Final deterministic tie-breaker** (when still === `0`):
        - `b.createdAt.localeCompare(a.createdAt)` (`createdAt DESC`), then `a.id.localeCompare(b.id)`.

#### B. `src/server/items.ts` (MODIFY)
In `GET /api/collections/:id/items`:
1. Sort each facet list (`facets[field.fieldKey]`) using `compareTextWithScriptOrder`.
2. Resolve sort parameters strictly from `visibleFields` (so Guests never infer or sort by `hiddenFromGuests` fields):
   ```ts
   const rawSortBy = typeof req.query.sortBy === 'string' ? req.query.sortBy.trim() : '';
   const rawSortDir =
     req.query.sortDir === 'asc' || req.query.sortDir === 'desc' ? req.query.sortDir : null;
   const defaultSort = getDefaultSortForCollection(visibleFields);
   const resolvedSortBy = rawSortBy || defaultSort.sortBy;
   const resolvedSortDir: 'asc' | 'desc' = rawSortBy
     ? (rawSortDir ?? 'desc')
     : (rawSortDir ?? defaultSort.sortDir);
   ```
3. Replace inline sorting and local `compareFieldValues` with:
   ```ts
   filtered = sortCollectionItems(filtered, visibleFields, resolvedSortBy, resolvedSortDir);
   ```

#### C. `src/lib/localGuestStore.ts` (MODIFY)
In `queryLocalItems`:
1. Trim non-empty facet values (`String(val).trim()`) and sort each facet list using `compareTextWithScriptOrder`.
2. Resolve `resolvedSortBy` / `resolvedSortDir` using the exact same `getDefaultSortForCollection(col.fields)` rule when `params.get('sortBy')` is omitted or empty.
3. Replace inline sorting and local `compareFieldValues` with `sortCollectionItems(filtered, col.fields, resolvedSortBy, resolvedSortDir)`.

#### D. `tests/unit/sorting.test.ts` (NEW) & `tests/integration/api.integration.mjs` (MODIFY)
- **`tests/unit/sorting.test.ts`** must verify:
  - `getScriptSortGroup`: digits (`0`), Russian/Belarusian/Ukrainian Cyrillic (`1`), ASCII & accented Latin (`2`), other scripts e.g. CJK/Greek (`3`), pure punctuation/empty (`4`), and leading quote/whitespace stripping (`«Метро 2033»` → `1`).
  - `compareTextWithScriptOrder`: full ordering `2` < `10` < `1984` < `Адитя` < `Дмитрий` < `Ежик` < `Ёж` < `«Метро 2033»` < `Том` < `Іван` < `Asi Wind` < `Gergely Orosz` < `Magdalena` < `---`, plus case-insensitivity.
  - `getDefaultSortForCollection`: Books (`author` `asc`), Vinyls (`artist_or_band` `asc`), custom `Brand` label (`asc`), Board Games (`name` `asc`), `album_title` (`asc`), first `text` fallback (`asc`), and image/textarea-only fallback (`createdAt` `desc`).
  - `compareFieldValuesWithDirection`: empty values (`null`, `undefined`, `''`, `'   '`) always sorted last in both `asc` and `desc`; numeric/currency numeric sort; boolean sort; script-aware string sort.
  - `sortCollectionItems`: does not mutate input; secondary ascending title tie-breaker for shared authors/artists; `createdAt DESC` final tie-breaker; unknown/hidden `sortBy` falls back safely.
- **`tests/integration/api.integration.mjs`** must add assertions verifying:
  - `GET /api/collections/:id/items` without `sortBy` on a Books collection defaults to `author` `asc`, sorting **Numbers → Cyrillic → Latin** with empty author last and secondary title ascending tie-breaker for books sharing an author.
  - Facets (`facets.author`) are sorted **Numbers → Cyrillic → Latin**.
  - When `author` is marked `hiddenFromGuests: true`, a read-only Guest calling `GET /api/collections/:id/items` (without `sortBy` or with `?sortBy=author`) does **NOT** sort by the hidden `author` field (falls back to visible primary title / `createdAt`), preserving Guest hidden-field privacy.

---

### 12.4 Slice 2 — `src/components/CollectionWorkspace.tsx` (MODIFY)

#### Frozen Cross-Slice Prop Interface (Shared with Slice 3 `App.tsx`)
```ts
export interface CollectionWorkspaceProps {
  collectionId: string;
  currentUserId?: string;
  addItemRequestNonce?: number;
  showHeaderManageActions?: boolean;
  onBack: () => void;
  onOpenCustomize?: (collection: CollectionDetail) => void;
  onItemCountChanged?: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
  refreshTrigger: number;
}
```

#### Exact Behavioral & UI Requirements

1. **Safe `addItemRequestNonce` Handling (No Stale Auto-Open on Mount/Switch)**:
   - Initialize `const lastHandledAddNonceRef = useRef(addItemRequestNonce ?? 0);` so remounting `CollectionWorkspace` for a new `collectionId` when `addItemRequestNonce > 0` NEVER opens the modal automatically.
   - In `useEffect`:
     ```ts
     useEffect(() => {
       if (
         addItemRequestNonce !== undefined &&
         addItemRequestNonce > lastHandledAddNonceRef.current &&
         collection?.canEdit
       ) {
         lastHandledAddNonceRef.current = addItemRequestNonce;
         setModalItem(null);
       }
     }, [addItemRequestNonce, collection?.canEdit]);
     ```
2. **Header Row Cleanup**:
   - Default `showHeaderManageActions = false`.
   - Remove `Add Item` from the workspace header completely (keep `Add First Item` inside the empty-collection CTA card).
   - Render `Export CSV` and `Customize Structure` (if `onOpenCustomize` is provided) in the workspace header **ONLY** when `collection.canEdit && showHeaderManageActions` (i.e., Local Guest Mode). Registered users see a clean workspace header with no right-side action clutter.
3. **Zero-Waterfall Smart Default Sorting**:
   - Replace `sortBy`/`sortDir` state with `userSortBy: string | null` (`null` initially) and `userSortDir: 'asc' | 'desc' | null` (`null` initially), both reset to `null` when `collectionId` changes.
   - Compute `defaultSort = useMemo(() => collection ? getDefaultSortForCollection(collection.fields) : { sortBy: 'createdAt', sortDir: 'desc' as const }, [collection]);`.
   - Compute `effectiveSortBy = userSortBy ?? defaultSort.sortBy;` and `effectiveSortDir = userSortDir ?? defaultSort.sortDir;`.
   - Inside `loadItems`:
     - Only set `params.set('sortBy', userSortBy)` and `params.set('sortDir', userSortDir)` when `userSortBy !== null` / `userSortDir !== null`. (When both are `null`, omit `sortBy` and `sortDir` so the server resolves the identical default sort on the initial parallel fetch with zero waterfall.)
     - `loadItems` dependency array includes `userSortBy, userSortDir` (and **NOT** `collection`).
   - Sort `<select>` displays `value={effectiveSortBy}`. On change to `nextSortBy`:
     - `setUserSortBy(nextSortBy);`
     - `setUserSortDir(nextSortBy === 'createdAt' || nextSortBy === 'updatedAt' ? 'desc' : 'asc');`
   - Direction toggle button displays `effectiveSortDir === 'asc' ? 'ASC' : 'DESC'`. On click:
     - `setUserSortBy(effectiveSortBy);`
     - `setUserSortDir(effectiveSortDir === 'asc' ? 'desc' : 'asc');`
4. **Compact Single-Row Toolbar & Collapsible Filters Drawer**:
   - Add `filtersOpen` state (`useState(false)`, reset to `false` on `collectionId` change).
   - Compute:
     ```ts
     const hasFilterControls =
       filterableFields.length > 0 ||
       (collection.statusTrackingEnabled &&
         collection.statusLabels.length > 0 &&
         collection.trackedMembers.length > 0);

     const activeNonSearchFilterCount =
       Object.values(fieldFilters).filter(Boolean).length +
       (statusUserId ? 1 : 0) +
       (statusLabelId ? 1 : 0);
     ```
   - Single compact toolbar row (`flex flex-col lg:flex-row lg:items-center gap-2.5`):
     1. Search input (`flex-1 min-w-0`),
     2. Right controls group (`flex flex-wrap items-center gap-2 shrink-0`):
        - Sort dropdown + `ASC`/`DESC` toggle,
        - **`Filters`** toggle button (rendered when `hasFilterControls`):
          - `aria-expanded={filtersOpen}`
          - `onClick={() => setFiltersOpen((o) => !o)}`
          - Shows `Filter` icon + `"Filters"` label + count pill (`activeNonSearchFilterCount`) when `activeNonSearchFilterCount > 0`.
          - Active styling (`bg-stone-900 text-white border-stone-900`) when `filtersOpen || activeNonSearchFilterCount > 0`; inactive styling (`bg-stone-50 hover:bg-stone-100 text-stone-700 border-stone-200`).
        - Grid / List view toggle,
        - Compact item count badge (`px-2.5 py-1.5 rounded-xl bg-stone-50 border border-stone-200 text-xs font-semibold text-stone-600`) showing `itemsData?.total ?? collection.itemCount` (e.g., `337` or `12 / 337` when filtered).
   - Collapsible filter drawer: rendered **ONLY** when `hasFilterControls && filtersOpen` (hidden by default!), containing dynamic field `<select>` filters, `Any Member` & status label `<select>` filters, and the `Reset` button when `hasActiveFilters`.

---

### 12.5 Slice 3 — Navbar, Settings Collections Panel & App Wiring

#### A. `src/components/CollectionsManagementPanel.tsx` (NEW)

##### Props Interface
```ts
export interface CollectionsManagementPanelProps {
  collections: CollectionSummary[];
  onOpenCustomize: (collection: CollectionDetail) => void;
  onCreateCollection: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}
```

##### Behavior & UI Requirements
- Orders collections via `sortCollectionsForTabs(collections)`.
- Top bar: total collection count (`<N> collection(s)`) on left + **`+ New Collection`** button (`bg-stone-900 hover:bg-stone-800 text-white`) on right calling `onCreateCollection`.
- Inline `role="alert"` error banner if fetching collection detail or exporting CSV fails.
- Empty state when `collections.length === 0` with a `+ New Collection` button.
- Per-collection card/row (`ul` list):
  - Left: collection icon inside accent badge (`getAccentStyle(col.accentColor)` + `renderCollectionIcon(col.icon, 'w-4 h-4')`), collection name, Family/Personal pill, `<itemCount> items`, and `<fieldCount> fields`.
  - Right (for `col.canEdit`):
    - **`Customize Structure`** button: sets `loadingCustomizeId(col.id)`, fetches `GET /api/collections/${col.id}` (`apiRequest<{ collection: CollectionDetail }>`), resets loading state in `finally`, and calls `onOpenCustomize(res.collection)`. Displays `Loader2` spinner while loading that row.
    - **`Export CSV`** button: sets `exportingCsvId(col.id)`, calls `downloadAuthenticatedFile(`/api/collections/${col.id}/export-csv`, `${col.name}.csv`)`, resets loading state in `finally`, and calls `onNotify('CSV exported.')`. Displays `Loader2` spinner while exporting that row.

#### B. `src/components/SettingsPage.tsx` (MODIFY)
1. Extend `SettingsTab`:
   ```ts
   export type SettingsTab = 'account' | 'collections' | 'tabs' | 'families' | 'guests' | 'admin';
   ```
2. Add `collections` entry to `SETTINGS_TAB_META`:
   ```ts
   collections: {
     title: 'Collections',
     subtitle: 'Customize collection fields and status labels, export CSV backups, or create new collections.',
   },
   ```
3. Import `CollectionDetail` from `../types`, `Layers` from `lucide-react`, and `CollectionsManagementPanel` from `./CollectionsManagementPanel`.
4. Extend `SettingsPageProps` with:
   ```ts
   onOpenCustomizeCollection: (detail: CollectionDetail) => void;
   onCreateCollection: () => void;
   ```
5. Add `Collections` item to `navItems` directly below `Account & Security` (before `Navigation Tabs`) with `Layers` icon and `badge: collections.length` (`badgeTone: 'stone'`).
6. When `effectiveTab === 'collections'`, render `<CollectionsManagementPanel collections={collections} onOpenCustomize={onOpenCustomizeCollection} onCreateCollection={onCreateCollection} onNotify={onNotify} />` inside the standard white section card.

#### C. `src/components/Navbar.tsx` (MODIFY)
1. Extend `NavbarProps` with:
   ```ts
   canAddItem?: boolean;
   onAddItem?: () => void;
   ```
2. **Simplify Settings Header Title**:
   - When `activeSettingsTab` is set, remove `Home / Settings /` completely and render only a subtle vertical divider (`<span className="h-5 w-px bg-stone-200 shrink-0" aria-hidden="true" />`) and `<span className="text-xs sm:text-sm font-semibold text-stone-900 truncate">{SETTINGS_TAB_META[activeSettingsTab].title}</span>`.
3. **Top Bar `+ Add Item` Button**:
   - Inside the right-side controls container, directly before the user profile button (or Local Guest controls), render when `canAddItem && onAddItem && !isReadOnlyGuest`:
     - Button with `Plus` icon, `<span className="hidden sm:inline">Add Item</span>`, `<span className="sm:hidden">Add</span>`, `aria-label="Add Item"`, `title="Add Item"`, styled in `bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold rounded-xl px-3 sm:px-3.5 py-1.5 sm:py-2 shadow-xs transition-colors cursor-pointer shrink-0`.
   - Ensure right-side user display name truncates cleanly on narrow mobile screens (`max-w-[84px] sm:max-w-[160px]`) so brand + `+ Add` + profile pill fits comfortably inside `390px` viewports with zero overflow.

#### D. `src/App.tsx` (MODIFY)
1. Add `const [addItemRequestNonce, setAddItemRequestNonce] = useState(0);`.
2. Reset `setAddItemRequestNonce(0)` inside `handleSelectCollection`, `handleGoHome`, and `handleForcedLogout`.
3. Compute:
   ```ts
   const canAddItem = Boolean(
     !isOnSettings &&
       activeCollectionId &&
       principal.type !== 'guest' &&
       activeCollectionSummary?.canEdit
   );
   ```
4. Pass `canAddItem={canAddItem}` and `onAddItem={() => setAddItemRequestNonce((n) => n + 1)}` to `<Navbar>`.
5. Pass `addItemRequestNonce={addItemRequestNonce}` and `showHeaderManageActions={principal.type === 'local_guest'}` to `<CollectionWorkspace>`.
6. Pass `onOpenCustomizeCollection={(detail) => setBuilderTarget(detail)}` and `onCreateCollection={() => setBuilderTarget(null)}` to `<SettingsPage>`.
7. In `CollectionBuilderModal`'s `onSaved(savedCol, isNew)`: when `isNew` is `true`, call `setSettingsTab(null)` before `setActiveCollectionId(savedCol.id)` so creating a collection from `Settings → Collections` closes Settings and opens the new collection immediately.

### 12.6 Security & Privacy Invariants

1. **Guest Hidden-Field / Sort-Oracle Protection**: `GET /api/collections/:id/items` passes **only `visibleFields`** into `getDefaultSortForCollection` and `sortCollectionItems`. A Guest can never trigger default or explicit sorting on a field with `hiddenFromGuests = true`.
2. **Guest Read-Only Enforcement**: `canAddItem` is strictly `false` when `principal.type === 'guest'`; `Navbar` also guards with `!isReadOnlyGuest`; `SettingsPage` and `CollectionsManagementPanel` only render for `principal.type === 'user'`.
3. **CSV Safety**: `CollectionsManagementPanel` delegates CSV downloads to the existing authenticated `/api/collections/:id/export-csv` endpoint (formula-escaped on the server via `src/lib/security.ts`).

### 12.7 Edge Cases

1. **Switching Collections After Clicking `+ Add Item`**: Remounting `CollectionWorkspace` initializes `lastHandledAddNonceRef` from the current `addItemRequestNonce` prop (and `App.tsx` resets it to `0`), ensuring the Create Item modal never opens unexpectedly on the new collection.
2. **Collection With No Filterable Fields and Status Tracking Disabled**: `hasFilterControls` is `false` → `Filters` toggle button and filter drawer are omitted cleanly.
3. **Active Filter Applied While Drawer Is Collapsed**: For example, clicking a Quick-Select status pill (`Reading`) while `filtersOpen === false` displays the active count badge (`1`) on the `Filters` button so the user always sees that a filter is active.
4. **Local Guest Mode**: Has no `SettingsPage`, so `showHeaderManageActions={principal.type === 'local_guest'}` keeps `Export CSV` and `Customize Structure` accessible in `CollectionWorkspace` while `+ Add Item` appears in the top `Navbar`.
5. **Leading Quotes & Accents**: Titles/authors like `«Метро 2033»`, `"1984"`, `Ёж`, `Іван`, `Émile` classify into the correct script group and collate cleanly without sorting ahead of `А` due to punctuation.

### 12.8 Testable Acceptance Criteria

1. **`npm run lint`** passes with zero TypeScript errors (`strict: true`).
2. **`npm test`** passes including all new `tests/unit/sorting.test.ts` cases (`getScriptSortGroup`, `compareTextWithScriptOrder`, `getDefaultSortForCollection`, `compareFieldValuesWithDirection`, `sortCollectionItems`).
3. **`npm run build`** succeeds cleanly.
4. **PostgreSQL 16 Integration Suite** (`TEST_DATABASE_URL=... node --test 'tests/integration/api.integration.mjs'`) passes including default `author` `asc` Numbers → Cyrillic → Latin sorting, script-sorted facets, empty values last, and Guest hidden-field sort-oracle protection.
5. **Desktop (`>= 1280px`) & Mobile (`~390×844`) Browser Verification**:
   - Books Library defaults to `Author (ASC)` in Numbers → Cyrillic → Latin order with shared-author titles sorted ascending; Vinyl Records defaults to `Artist or Band (ASC)`.
   - Filter dropdowns are hidden by default; clicking `Filters` expands/collapses them and shows the active non-search filter count badge.
   - Workspace header omits `Export CSV`, `Customize Structure`, and `Add Item` for registered users; top `Navbar` displays `+ Add Item` (`+ Add` on `< sm`) beside the user name and opens Create Item for the active collection without stale auto-open on collection switch.
   - Settings top `Navbar` displays only the active setting title (no `Home / Settings /` prefix); `Settings → Collections` provides working `Customize Structure`, `Export CSV`, and `+ New Collection` actions.



---

## 13. Creatable Select for Genre and Language (`feat/creatable-select-genre-language`)

**Status:** Approved for Implementation  
**Target Repository:** `Dmitriy-Butramyou/home-collection`  
**Database Migrations:** None — `genre` and `language` remain `text` fields stored in `collection_items.data` JSONB; distinct values are computed dynamically from existing items in the collection via `facets`.  
**Pipeline:** `architect` → `engineer` (2 parallel non-overlapping slices) → `tester` → `reviewer`

---

### 13.1 Problem Statement & Goals

In `DynamicItemModal`, the `Genre` (`genre`) and `Language` (`language`) fields currently render as plain free-text `<input type="text">` controls. Users must remember exact spelling and capitalization across items (e.g., `Sci-Fi` vs `sci-fi` vs `Science Fiction`, or `English` vs `english`), which fragments collection filters and facets.

This feature upgrades `Genre` and `Language` in the item create/edit modal to an accessible **Creatable Select** combobox backed by the collection's live distinct values:

1. **Reuse Existing Values Effortlessly:** Opening or focusing the `Genre` or `Language` input displays all existing distinct values from the current collection (sorted with the existing script-aware collation).
2. **Filter & Create Inline:** Typing filters existing options case-insensitively by substring. When the trimmed input does not match any existing option (case-insensitively), a **`+ Add "<trimmed>"`** option appears in the dropdown, AND simply leaving the typed text in the input and clicking Save also persists the new value directly without requiring an extra click.
3. **Always Available Regardless of `isFilterable`:** Both the PostgreSQL backend (`GET /api/collections/:id/items`) and Local Guest Mode (`queryLocalItems`) populate `facets[field.fieldKey]` for `genre` and `language` even when a user has toggled `isFilterable: false` on those fields, while strictly respecting Guest `hiddenFromGuests` privacy.
4. **Zero Schema or Data Breaking Changes:** `genre` and `language` keep `fieldType: 'text'` and existing `validateItemDataAgainstFields` rules; all existing items and collections work immediately with no migration.

---

### 13.2 Parallel File Ownership Slices (Strictly Non-Overlapping)

Parallel `engineer` subagents **MUST ONLY** create or modify files in their assigned slice. No file appears in more than one slice.

| Slice | Owner Role | Exact Files (Create / Modify) |
| --- | --- | --- |
| **Slice A** | Shared Core, Backend/Local Facets & Unit/Integration Tests | `src/lib/fieldCatalog.ts` (MODIFY)<br>`src/lib/creatableSelect.ts` (NEW)<br>`src/server/items.ts` (MODIFY)<br>`src/lib/localGuestStore.ts` (MODIFY)<br>`tests/unit/fieldCatalog.test.ts` (MODIFY)<br>`tests/unit/creatableSelect.test.ts` (NEW)<br>`tests/unit/localGuestStore.test.ts` (MODIFY)<br>`tests/integration/api.integration.mjs` (MODIFY) |
| **Slice B** | Frontend Components | `src/components/CreatableSelectInput.tsx` (NEW)<br>`src/components/DynamicItemModal.tsx` (MODIFY)<br>`src/components/CollectionWorkspace.tsx` (MODIFY) |

> **Coordination Rule:** Slice B MUST import `isDynamicSelectField` from `../lib/fieldCatalog` and `getCreatableSelectState` from `../lib/creatableSelect` using the exact frozen signatures in Section 13.3 below.

---

### 13.3 Shared Field Metadata & Pure Helpers (Slice A)

Both modules MUST remain **strictly browser- and server-safe** (zero Node.js built-ins, zero DOM/window globals, zero React/Express imports).

#### A. `src/lib/fieldCatalog.ts` (MODIFY)

Export the following constant and predicate:

```ts
export const DYNAMIC_SELECT_FIELD_KEYS: ReadonlySet<string> = new Set([
  'genre',
  'language',
]);

export function isDynamicSelectField(
  field: Pick<CollectionFieldDefinition, 'fieldKey' | 'catalogKey' | 'fieldType'>
): boolean {
  if (field.fieldType !== 'text') return false;
  const effectiveKey = (field.catalogKey?.trim() || field.fieldKey).trim();
  return DYNAMIC_SELECT_FIELD_KEYS.has(effectiveKey);
}
```

- Returns `true` **only** when `field.fieldType === 'text'` AND `(field.catalogKey?.trim() || field.fieldKey).trim()` is in `DYNAMIC_SELECT_FIELD_KEYS` (`'genre'` or `'language'`).
- Returns `false` for non-text field types (e.g., `'select'`, `'textarea'`, `'number'`), even if `fieldKey` is `'genre'` or `'language'`.
- Returns `true` for a renamed custom `fieldKey` whose `catalogKey` is `'genre'` or `'language'` (as long as `fieldType === 'text'`), and `true` when `catalogKey` is `null`/`undefined`/`''` and `fieldKey` is `'genre'` or `'language'`.
- Returns `false` when `catalogKey` is set to another catalog key (e.g., `catalogKey: 'author'`).

#### B. `src/lib/creatableSelect.ts` (NEW)

Export the following interface and pure helper:

```ts
export interface CreatableSelectState {
  normalizedOptions: string[];
  filteredOptions: string[];
  trimmedInput: string;
  exactMatch: string | null;
  canCreate: boolean;
}

export function getCreatableSelectState(
  options: readonly string[],
  inputValue: string
): CreatableSelectState
```

Exact behavior:
1. **`normalizedOptions`**:
   - Iterate `options` in original order.
   - Trim each value; skip empty/whitespace-only strings.
   - Deduplicate **case-insensitively** (`trimmed.toLowerCase()`), keeping the first occurrence's original casing and order.
2. **`trimmedInput`**: `inputValue.trim()`.
3. **`filteredOptions`**:
   - If `trimmedInput === ''`: return a copy of `normalizedOptions` (all normalized options).
   - Otherwise: return `normalizedOptions.filter((opt) => opt.toLowerCase().includes(trimmedInput.toLowerCase()))`.
4. **`exactMatch`**:
   - If `trimmedInput === ''`: `null`.
   - Otherwise: the first entry in `normalizedOptions` where `opt.toLowerCase() === trimmedInput.toLowerCase()`, or `null` if none matches.
5. **`canCreate`**:
   - `Boolean(trimmedInput) && exactMatch === null`.

---

### 13.4 Backend & Local Guest Mode Facets (Slice A)

#### A. `src/server/items.ts` (MODIFY)

- Import `isDynamicSelectField` from `'../lib/fieldCatalog'`.
- In `GET /api/collections/:id/items`, update the `facets` loop (which iterates strictly over `visibleFields`):
  ```ts
  // Compute available facets from visible filterable or dynamic-select fields across the whole collection
  const facets: Record<string, string[]> = {};
  for (const field of visibleFields) {
    if (!field.isFilterable && !isDynamicSelectField(field)) continue;
    const distinct = new Set<string>();
    for (const item of allHydrated) {
      const val = item.data[field.fieldKey];
      if (val !== null && val !== undefined && String(val).trim() !== '') {
        distinct.add(String(val).trim());
      }
    }
    facets[field.fieldKey] = Array.from(distinct).sort(compareTextWithScriptOrder);
  }
  ```
- Existing `POST /api/collections/:id/items` and `PUT /api/collections/:id/items/:itemId` require no changes: `validateItemDataAgainstFields` already trims and validates `fieldType: 'text'` up to 500 characters.
- Note: `CollectionWorkspace` derives filter-drawer fields exclusively from `collection.fields.filter((f) => f.isFilterable)`, so computing `facets[field.fieldKey]` when `isFilterable === false && isDynamicSelectField(field)` does **not** expose an unwanted filter dropdown in the Filter Drawer—it solely supplies suggestions to `DynamicItemModal`.

#### B. `src/lib/localGuestStore.ts` (MODIFY)

- Import `isDynamicSelectField` from `'./fieldCatalog'`.
- In `queryLocalItems`, update the `facets` loop with the identical condition:
  ```ts
  const facets: Record<string, string[]> = {};
  for (const field of col.fields) {
    if (!field.isFilterable && !isDynamicSelectField(field)) continue;
    const values = new Set<string>();
    for (const item of allItems) {
      const val = item.data[field.fieldKey];
      if (val !== null && val !== undefined && String(val).trim() !== '') {
        values.add(String(val).trim());
      }
    }
    facets[field.fieldKey] = Array.from(values).sort(compareTextWithScriptOrder);
  }
  ```

---

### 13.5 Frontend UI Components (Slice B)

#### A. `src/components/CreatableSelectInput.tsx` (NEW)

Reusable, accessible creatable combobox styled in the existing warm editorial Tailwind CSS v4 theme (`stone-50`/`stone-200`/`stone-900` inputs, white elevated popover, `amber` create-row accent).

##### Props Interface
```ts
export interface CreatableSelectInputProps {
  id?: string;
  label: string;
  value: string;
  options: readonly string[];
  required?: boolean;
  placeholder?: string;
  disabled?: boolean;
  onChange: (nextValue: string) => void;
}
```

##### Required Behavior & Accessibility
1. **ARIA Combobox Pattern:**
   - `<input type="text">` has `id={inputId}`, `role="combobox"`, `aria-autocomplete="list"`, `aria-expanded={isOpen}`, `aria-controls={listboxId}`, `aria-activedescendant={activeOptionId}`, `autoComplete="off"`, `required={required}`, `disabled={disabled}`, and `placeholder={placeholder ?? `Select or type ${label.toLowerCase()}...`}`.
   - Popover list has `id={listboxId}` and `role="listbox"` with `aria-label={`${label} options`}`.
   - Each selectable row (existing option or `+ Add "<trimmed>"` row) has a unique `id`, `role="option"`, and `aria-selected={isSelected}`.
2. **State Derivation:**
   - Compute `{ normalizedOptions, filteredOptions, trimmedInput, exactMatch, canCreate } = useMemo(() => getCreatableSelectState(options, value), [options, value])`.
   - Build the interactive option list: all `filteredOptions` followed by the create option (when `canCreate === true`).
   - Clamp or reset `highlightedIndex` whenever the option count changes or the dropdown closes.
3. **Inline Controls (inside the relative input wrapper):**
   - **Clear (`X`) button**: rendered when `value.length > 0 && !disabled`. Clicking calls `onChange('')`, opens the dropdown, and focuses the input. `aria-label={`Clear ${label}`}`.
   - **Chevron toggle button**: `ChevronDown` (rotates 180° when `isOpen`). Clicking toggles `isOpen` and focuses the input when opening. `aria-label={isOpen ? `Close ${label} options` : `Open ${label} options`}`.
4. **Direct Typing & Save Without Extra Click:**
   - Typing calls `onChange(e.target.value)` immediately and opens the dropdown.
   - If the user types a new value (e.g., `"Cyberpunk"`) and clicks the modal's Save button without clicking `+ Add "Cyberpunk"`, `formData[field.fieldKey]` already holds `"Cyberpunk"` and saves cleanly.
5. **Option Selection & Create Row:**
   - Option buttons use `onMouseDown={(e) => e.preventDefault()}` so clicking does not blur the input before `onClick` fires.
   - Selecting an existing option calls `onChange(option)` and closes the dropdown.
   - Currently selected option (case-insensitively matching `exactMatch`) displays a subtle `Check` icon (`lucide-react`).
   - When `canCreate === true`, render a distinct row with `Plus` icon and text `Add "${trimmedInput}"` (separated by a top border if `filteredOptions.length > 0`). Clicking calls `onChange(trimmedInput)` and closes the dropdown.
   - When `normalizedOptions.length === 0 && !canCreate`, render a subtle non-interactive hint (`No existing ${label.toLowerCase()} values yet — type to add one.`).
6. **Keyboard Navigation (`onKeyDown`):**
   - `ArrowDown`: prevents default; opens dropdown if closed (highlighting index `0` if options exist), or advances `highlightedIndex` with wrap-around.
   - `ArrowUp`: prevents default; opens dropdown if closed (highlighting last option if options exist), or decrements `highlightedIndex` with wrap-around.
   - `Enter`: when `isOpen && highlightedIndex >= 0` and a valid option is highlighted, calls `e.preventDefault()`, selects that option (`onChange(selectedValue)`), and closes the dropdown. When no option is highlighted (`highlightedIndex === -1`), does **not** prevent default so standard form submission still works.
   - `Escape`: when `isOpen`, calls `e.preventDefault()`, `e.stopPropagation()`, and closes the dropdown without closing the surrounding modal.
   - `Tab`: closes the dropdown and lets focus advance naturally.
7. **Click-Outside Dismissal:**
   - Attach a `document` `mousedown` listener while `isOpen` is `true`; close the dropdown when clicking outside the component's root ref.

#### B. `src/components/DynamicItemModal.tsx` (MODIFY)

1. Import `isDynamicSelectField` from `'../lib/fieldCatalog'` and `CreatableSelectInput` from `'./CreatableSelectInput'`.
2. Extend `DynamicItemModalProps`:
   ```ts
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
   ```
3. In `renderFieldInput(field)`:
   - Link `<label htmlFor={`field-${field.fieldKey}`}>` for dynamic-select fields.
   - When `isDynamicSelectField(field)` is `true`, render:
     ```tsx
     <CreatableSelectInput
       id={`field-${field.fieldKey}`}
       label={field.label}
       value={strVal}
       options={fieldSuggestions?.[field.fieldKey] ?? []}
       required={field.isRequired}
       onChange={(nextVal) => setFieldValue(field.fieldKey, nextVal)}
     />
     ```
   - All other field types (`image`, `textarea`, `select`, `boolean`, `date`, `number`, `currency`, `url`, and other `text` fields) remain unchanged.

#### C. `src/components/CollectionWorkspace.tsx` (MODIFY)

1. Pass `fieldSuggestions={itemsData?.facets}` to `<DynamicItemModal />`:
   ```tsx
   <DynamicItemModal
     collection={collection}
     item={modalItem}
     fieldSuggestions={itemsData?.facets}
     onClose={() => setModalItem(undefined)}
     ...
   />
   ```
2. Because `onSaved` and `onDeleted` already invalidate the default cache and invoke `loadItems()`, any newly created `Genre` or `Language` value immediately appears in `itemsData.facets` for subsequent item creations/edits.

---

### 13.6 Security & Privacy Invariants

1. **Guest Hidden-Field & Search-Oracle Protection:**
   - In `GET /api/collections/:id/items`, `facets` is computed strictly over `visibleFields` (`isGuest ? fields.filter((f) => !f.hiddenFromGuests) : fields`) and `allHydrated` (already passed through `sanitizeItemForGuest`).
   - If a collection marks `genre` or `language` with `hiddenFromGuests: true`, `facets.genre` / `facets.language` MUST NOT be present in Guest responses, even though `isDynamicSelectField(field)` is `true`.
2. **Guest Read-Only Enforcement:**
   - Named read-only Guests cannot create or edit items (`collection.canEdit === false`, global `enforceGuestReadOnly`, and `requireUser` on `POST`/`PUT` item routes).
3. **Validation & XSS Safety:**
   - Values selected or created through `CreatableSelectInput` are plain strings rendered via React text nodes (no `dangerouslySetInnerHTML`) and validated server-side by `validateItemDataAgainstFields` (`text` max length 500, trimmed).

---

### 13.7 Edge Cases

1. **Empty Collection / No Existing Values Yet:** `fieldSuggestions?.[field.fieldKey]` is `[]` or `undefined` → dropdown displays the subtle hint (`No existing genre values yet — type to add one.`), and typing immediately shows `+ Add "<typed>"` and saves directly on submit.
2. **Case-Insensitive Duplicate Prevention in Suggestions:** If options contain `['Fantasy', 'fantasy', '  Fantasy  ']`, `getCreatableSelectState` deduplicates them to `['Fantasy']`; typing `'fantasy'` or `'  FANTASY '` matches `'Fantasy'` as `exactMatch` and sets `canCreate = false` (preventing a redundant `+ Add "fantasy"` row).
3. **Whitespace-Only Input:** Typing `'   '` results in `trimmedInput === ''`, `exactMatch === null`, `canCreate === false`, and `filteredOptions === normalizedOptions`; saving submits `null` (or triggers required-field error if `field.isRequired`).
4. **Active Filters in Workspace:** `facets` in both `src/server/items.ts` and `src/lib/localGuestStore.ts` are computed from `allHydrated` / `allItems` (unfiltered), so `DynamicItemModal` always shows all existing `Genre` and `Language` values in the collection even when a search or filter is active in the workspace.
5. **Field With `isFilterable: false`:** If a user unchecks "Filterable" on `Genre` or `Language` in Collection Builder, `facets` still populates `genre`/`language` for the modal combobox without adding them to the workspace Filter Drawer.
6. **Non-Text Field Named `genre`/`language`:** If a custom field has `fieldKey: 'genre'` and `fieldType: 'select'`, `isDynamicSelectField` returns `false`, so it continues rendering as a standard `<select>` with its configured `field.options`.
7. **Script / Multilingual Values:** Cyrillic, accented Latin, and numeric values (e.g., `Фантастика`, `Русский`, `English`, `日本語`) are sorted via `compareTextWithScriptOrder` and filtered case-insensitively with `.toLowerCase().includes(...)`.
8. **Pressing `Escape` Inside Open Dropdown:** Closes only the combobox listbox (`e.stopPropagation()`) without accidentally dismissing the modal.

---

### 13.8 Testable Acceptance Criteria

#### Automated Verification (Slice A + Full Suite)
1. **`npm run lint`** passes with zero TypeScript errors (`"strict": true`).
2. **`npm test`** passes including:
   - `tests/unit/fieldCatalog.test.ts`:
     - `isDynamicSelectField` returns `true` for `text` fields with `fieldKey`/`catalogKey` `'genre'` or `'language'` (including custom `fieldKey` with `catalogKey: 'genre'`), and `false` for non-`text` field types (`select`, `textarea`, `number`) or other catalog/field keys (`author`, `name`, `group`).
   - `tests/unit/creatableSelect.test.ts` (NEW):
     - `getCreatableSelectState` trims and deduplicates options case-insensitively while preserving first-seen casing and order.
     - Filters options case-insensitively by substring.
     - Detects case-insensitive `exactMatch` (including surrounding whitespace) and sets `canCreate = false`.
     - Sets `canCreate = true` with `exactMatch = null` when `trimmedInput` is non-empty and not an exact match.
     - Returns `canCreate = false` and all `normalizedOptions` for empty or whitespace-only input.
   - `tests/unit/localGuestStore.test.ts`:
     - `queryLocalItems` includes `facets.genre` and `facets.language` with distinct sorted values even when both fields have `isFilterable: false`.
3. **`npm run build`** succeeds cleanly (both Vite client bundle and `dist/server.cjs`).
4. **PostgreSQL 16 Integration Suite** (`TEST_DATABASE_URL=... node --test 'tests/integration/api.integration.mjs'`):
   - `GET /api/collections/:id/items` returns populated `facets.genre` and `facets.language` for registered users even when `genre` and `language` have `isFilterable: false`.
   - When `genre` or `language` is marked `hiddenFromGuests: true`, Guest `GET /api/collections/:id/items` omits those keys from both `facets` and `items[].data`.

#### End-to-End UI Verification
5. **Create & Edit Item Modal (Desktop & Mobile):**
   - Opening Add Item or Edit Item on a collection with `Genre` and `Language` renders the creatable combobox (`role="combobox"`) for both fields, while `Author` / `Title` / other `text` fields remain standard text inputs.
   - Focusing/clicking `Genre` or `Language` opens the listbox with existing values from the collection.
   - Typing filters suggestions live; typing a novel value displays `+ Add "<value>"`; clicking `+ Add "<value>"` or directly clicking Save persists the new value, and reopening Add Item shows the newly added value in the dropdown.
   - Keyboard navigation (`ArrowDown`, `ArrowUp`, `Enter`, `Escape`), clear (`X`) button, chevron toggle, and click-outside dismissal all operate cleanly without layout overflow.


---

## 14. Random Choose Wheel & Slot-Machine Picker (`feat/random-choose-wheel`)

**Status:** Approved for Implementation  
**Target Repository:** `Dmitriy-Butramyou/home-collection`  
**Database Migrations:** None — operates purely over existing `GET /api/collections/:id/items` (and Local Guest Mode `queryLocalItems`) read endpoints with zero backend or schema changes.  
**Pipeline:** `architect` → `engineer` (3 parallel non-overlapping slices) → `tester` → `reviewer`

---

### 14.1 Problem Statement & Goals

Users with rich personal or family collections (e.g., Books, Vinyl Records, Board Games, Movies) often want a fun, fair way to decide what to read, listen to, or play next—either across the entire collection or narrowed down by in-modal filters (such as unread books, a specific genre, or a family member's backlog).

This feature adds a warm, vintage editorial **Random Choose Wheel & Slot-Machine Picker** accessible directly from `CollectionWorkspace`:

1. **Adaptive Fair Picker (`<= 16` vs `> 16` items):**
   - **Choice Wheel (`1..16` items):** Custom SVG circular wheel in a warm vintage editorial palette (6-tone muted cream, sage, ochre, slate, blush, terracotta) with a double charcoal/cream rim, top downward triangular pointer, radial slice labels, stationary center medallion with `Dice5` icon, and smooth cubic-bezier spin deceleration.
   - **Slot-Machine Reel (`> 16` items):** Automatically switches to a matching vintage-framed vertical slot reel showing 5 rows at a time (`56px` each, `280px` viewport) with cream top/bottom fade masks, highlighted center selection band with inward left/right pointers, palette accent bars, miniature cover thumbnails, and smooth vertical deceleration—keeping large collections crisp and legible without cramped 50-slice wedges.
2. **In-Modal Filtering & Session Exclusions:**
   - Initializes from the workspace's active filters (`q`, `fieldFilters`, `statusUserId`, `statusLabelId`) and seeds immediately from `initialItems` to avoid initial flicker, then allows independent filtering inside the modal via `GET /api/collections/:id/items?...&pageSize=500`.
   - Supports **"Exclude & Spin Again"** to temporarily omit previously picked items during the current modal session, with a one-click restore pill showing excluded count.
3. **Winner Reveal & Quick Actions:**
   - Displays the selected item's cover (`CoverImage`), title, and up to 3 `showOnCard` metadata chips, with **`Open Item`** (closes picker and opens `DynamicItemModal`), **`Spin Again`**, and **`Exclude & Spin Again`**.
4. **Universal Access (Registered Users, Local Guests & Read-Only Guests):**
   - Visible to **both editors and read-only Guests** whenever the collection has `> 0` items. Strictly read-only (`GET` only), respecting all Guest hidden-field and search-oracle invariants automatically.

---

### 14.2 Parallel File Ownership Slices (Strictly Non-Overlapping)

Parallel `engineer` subagents **MUST ONLY** create or modify files in their assigned slice. No file appears in more than one slice.

| Slice | Owner Role | Exact Files (Create / Modify) |
| --- | --- | --- |
| **Slice A** | Pure Domain & Animation Math + Unit Tests | `src/lib/randomPicker.ts` (NEW)<br>`tests/unit/randomPicker.test.ts` (NEW) |
| **Slice B** | Wheel & Slot Reel Visual Components | `src/components/RandomChoiceWheel.tsx` (NEW)<br>`src/components/RandomChoiceSlotReel.tsx` (NEW) |
| **Slice C** | Picker Modal & Workspace Integration | `src/components/RandomPickerModal.tsx` (NEW)<br>`src/components/CollectionWorkspace.tsx` (MODIFY) |

> **Coordination Rule:** Slices B and C MUST import types and helpers from `../lib/randomPicker` using the exact frozen signatures in Section 14.3, and Slice C MUST render `RandomChoiceWheel` and `RandomChoiceSlotReel` using the exact frozen prop interfaces in Section 14.4.

---

### 14.3 Frozen Domain & Animation Math Contract — Slice A (`src/lib/randomPicker.ts`)

`src/lib/randomPicker.ts` MUST be **strictly browser- and server-safe** (zero Node.js built-ins, zero DOM-only globals required at import time, zero React/Express imports).

#### Exported Constants, Types & Signatures

```ts
import type { CollectionField, CollectionItem } from '../types';

export const WHEEL_MAX_ITEMS = 16;

export interface WheelSliceColor {
  bg: string;
  text: string;
}

export const WHEEL_PALETTE: readonly WheelSliceColor[] = [
  { bg: '#efe3cc', text: '#2d2a26' }, // warm cream
  { bg: '#8a9677', text: '#faf6ef' }, // sage green
  { bg: '#c99c52', text: '#faf6ef' }, // vintage ochre
  { bg: '#506270', text: '#faf6ef' }, // slate blue
  { bg: '#e3bfb1', text: '#2d2a26' }, // muted blush
  { bg: '#b85c3e', text: '#faf6ef' }, // terracotta
] as const;

export type PickerMode = 'wheel' | 'slot';

export interface SlotReelStripOptions {
  totalSlots?: number;
  targetIndex?: number;
  random?: () => number;
}

export interface SlotReelStripResult<T> {
  strip: T[];
  winnerSlotIndex: number;
}

export function getPickerMode(itemCount: number): PickerMode;

export function getWheelSliceColors(count: number): WheelSliceColor[];

export function pickRandomIndex(count: number, random?: () => number): number;

export function computeWheelTargetRotation(
  currentRotationDeg: number,
  winnerIndex: number,
  sliceCount: number,
  extraSpins?: number,
  jitterRatio?: number
): number;

export function buildSlotReelStrip<T>(
  items: readonly T[],
  winnerIndex: number,
  options?: SlotReelStripOptions
): SlotReelStripResult<T>;

export function truncateWheelLabel(label: string, maxChars?: number): string;

export function getItemDisplayTitle(
  item: CollectionItem,
  titleField: CollectionField | null
): string;
```

#### Exact Behavioral & Mathematical Specifications

1. **`getPickerMode(itemCount: number): PickerMode`**
   - Returns `'wheel'` when `itemCount <= WHEEL_MAX_ITEMS` (`<= 16`), and `'slot'` when `itemCount > WHEEL_MAX_ITEMS` (`> 16`).

2. **`getWheelSliceColors(count: number): WheelSliceColor[]`**
   - If `count <= 0` or `!Number.isFinite(count)`: return `[]`.
   - Let `n = Math.floor(count)`.
   - If `n === 1`: return `[WHEEL_PALETTE[0]]`.
   - For `i = 0 .. n - 1`: assign `WHEEL_PALETTE[i % WHEEL_PALETTE.length]`.
   - **Wrap-around guard (for `n >= 2`):** If the last slice `n - 1` would receive `WHEEL_PALETTE[0]` (i.e., `(n - 1) % WHEEL_PALETTE.length === 0`, such as `n = 7` or `n = 13`), assign `WHEEL_PALETTE[1]` instead (since `1 !== 0` and `1 !== WHEEL_PALETTE.length - 1 = 5`).
   - **Invariants:**
     - `result.length === n`.
     - For every `1 <= i < n`: `result[i].bg !== result[i - 1].bg`.
     - For `n >= 2`: `result[n - 1].bg !== result[0].bg`.

3. **`pickRandomIndex(count: number, random?: () => number): number`**
   - If `!Number.isFinite(count) || Math.floor(count) <= 0`: return `-1`.
   - Let `n = Math.floor(count)`. If `n === 1`: return `0`.
   - If `random` is provided:
     - Call `const r = random();`
     - Clamp into `[0, 1)`: if `!Number.isFinite(r) || r <= 0` use `0`; if `r >= 1` return `n - 1`; otherwise return `Math.floor(r * n)`.
   - If `random` is omitted:
     - If `typeof globalThis.crypto?.getRandomValues === 'function'`, perform rejection sampling on a `Uint32Array(1)` (`const limit = Math.floor(0x100000000 / n) * n;`, loop until `val < limit`, return `val % n`) for uniform distribution with zero modulo bias.
     - Otherwise fallback to `Math.floor(Math.random() * n)`.

4. **`computeWheelTargetRotation(currentRotationDeg, winnerIndex, sliceCount, extraSpins = 6, jitterRatio = 0): number`**
   - **Frozen Angle Convention (MUST be shared identically by `RandomChoiceWheel.tsx` and `tests/unit/randomPicker.test.ts`):**
     - `0°` is **12 o'clock (top)**, increasing **clockwise** (`90°` = 3 o'clock, `180°` = 6 o'clock, `270°` = 9 o'clock).
     - For `sliceCount >= 1`, `sliceAngle = 360 / sliceCount`.
     - In the wheel's unrotated local coordinate system, slice `i` (`0 <= i < sliceCount`) spans `[i * sliceAngle, (i + 1) * sliceAngle]` clockwise from 12 o'clock, with bisector `sliceCenterDeg = (i + 0.5) * sliceAngle`.
     - When the wheel is rotated clockwise by `rotationDeg` (CSS `transform: rotate(${rotationDeg}deg)`), local angle `theta` appears at screen angle `(theta + rotationDeg) mod 360`.
     - Conversely, the local wheel angle currently positioned under the top 12 o'clock pointer (`0°`) is:
       `localAngleAtPointer = ((360 - (rotationDeg % 360)) % 360 + 360) % 360`.
   - **Calculation:**
     - If `sliceCount <= 0` or `!Number.isFinite(sliceCount)`: return `currentRotationDeg`.
     - Normalize `safeWinner = ((Math.trunc(winnerIndex) % sliceCount) + sliceCount) % sliceCount`.
     - `sliceAngle = 360 / sliceCount`.
     - Clamp `clampedJitter = Math.max(-0.3, Math.min(0.3, Number.isFinite(jitterRatio) ? jitterRatio : 0))`.
       - Because `clampedJitter ∈ [-0.3, 0.3]`, the landing point is strictly inside `[safeWinner * sliceAngle + 0.2 * sliceAngle, (safeWinner + 1) * sliceAngle - 0.2 * sliceAngle]`, never on a slice boundary.
     - `targetLocalDeg = (safeWinner + 0.5 + clampedJitter) * sliceAngle`.
     - `desiredMod = ((360 - (targetLocalDeg % 360)) % 360 + 360) % 360`.
     - `currentMod = ((currentRotationDeg % 360) + 360) % 360`.
     - `deltaToTarget = (desiredMod - currentMod + 360) % 360`.
     - `spins = Math.max(1, Math.floor(Number.isFinite(extraSpins) ? extraSpins : 6))`.
     - Return `currentRotationDeg + spins * 360 + deltaToTarget`.
   - **Invariants:**
     - Strictly monotonically increasing: `targetRotation >= currentRotationDeg + spins * 360 > currentRotationDeg`.
     - Landing accuracy: `Math.floor((((360 - (targetRotation % 360)) % 360 + 360) % 360) / (360 / sliceCount)) % sliceCount === safeWinner`.

5. **`buildSlotReelStrip<T>(items, winnerIndex, options?): SlotReelStripResult<T>`**
   - Defaults: `totalSlots = 42`, `targetIndex = 36` (leaving 5 trailing buffer items at indices `37..41`).
   - If `items.length === 0`: return `{ strip: [], winnerSlotIndex: -1 }`.
   - Clamp `safeTotal = Math.max(5, Math.floor(options?.totalSlots ?? 42))`.
   - Clamp `winnerSlotIndex = Math.min(Math.max(0, Math.floor(options?.targetIndex ?? 36)), safeTotal - 1)`.
   - Normalize `safeWinner = ((Math.trunc(winnerIndex) % items.length) + items.length) % items.length`.
   - Construction rules:
     - `items.length === 1`: fill all `safeTotal` slots with `items[0]`.
     - `items.length === 2`: use alternating index `(safeWinner + Math.abs(slot - winnerSlotIndex)) % 2` for every slot `0 <= slot < safeTotal`. Guarantees `strip[winnerSlotIndex] === items[safeWinner]` and zero back-to-back duplicates.
     - `items.length >= 3`: iterate `slot = 0 .. safeTotal - 1`:
       - If `slot === winnerSlotIndex`, pick `safeWinner`.
       - Otherwise, collect candidate indices `idx ∈ [0, items.length - 1]` excluding `prevIdx` (when `slot > 0`) and excluding `safeWinner` when `slot === winnerSlotIndex - 1` (so slot `winnerSlotIndex - 1` never duplicates the winner at `winnerSlotIndex`). Pick one uniformly via `pickRandomIndex(candidates.length, options?.random)`.
   - **Invariants:**
     - `strip.length === safeTotal`.
     - `strip[winnerSlotIndex] === items[safeWinner]`.
     - When `items.length >= 2`, for every `1 <= s < strip.length`: `strip[s] !== strip[s - 1]`.

6. **`truncateWheelLabel(label: string, maxChars = 18): string`**
   - `const trimmed = label.trim();`
   - If `!trimmed`: return `''`.
   - `const limit = Math.max(1, Math.floor(maxChars));`
   - If `trimmed.length <= limit`: return `trimmed`.
   - If `limit === 1`: return `'…'`.
   - Return `${trimmed.slice(0, limit - 1).trimEnd()}…`.

7. **`getItemDisplayTitle(item: CollectionItem, titleField: CollectionField | null): string`**
   - If `titleField`:
     - `const raw = item.data[titleField.fieldKey];`
     - If `raw !== null && raw !== undefined`:
       - `const str = String(raw).trim();`
       - If `str`: return `str`.
   - Fallback: return `'Untitled Item'`.

---

### 14.4 Frozen Visual Component Contracts — Slice B

#### A. `src/components/RandomChoiceWheel.tsx` (NEW)

##### Frozen Props Interface
```ts
export interface WheelSliceItem {
  id: string;
  label: string;
}

export interface RandomChoiceWheelProps {
  items: readonly WheelSliceItem[];
  rotationDeg: number;
  isSpinning: boolean;
  spinKey: number;
  highlightedIndex?: number | null;
  onSpinComplete?: () => void;
}
```

##### Visual & Behavioral Requirements
1. **Warm Vintage SVG Geometry (`viewBox="0 0 400 400"`, responsive `w-full max-w-[340px] sm:max-w-[380px] aspect-square mx-auto`):**
   - Center `(cx, cy) = (200, 200)`.
   - **Double vintage outer rim:** outer `#3b3831` ring (`r = 190`, stroke `#3b3831`), inner `#e8dec8` cream bezel (`r = 180`), and slice disc (`r = 172`).
   - **Slice rendering (matching Section 14.3 angle convention):**
     - Colors computed via `getWheelSliceColors(items.length)`.
     - Polar-to-Cartesian helper: `rad = ((angleDeg - 90) * Math.PI) / 180`, `x = 200 + r * Math.cos(rad)`, `y = 200 + r * Math.sin(rad)`.
     - When `items.length === 1`: render a full `<circle cx={200} cy={200} r={172} fill={colors[0].bg} />` (avoiding degenerate SVG arc paths).
     - When `items.length >= 2`: for slice `i`, draw wedge `<path>` from `startAngle = i * sliceAngle` to `endAngle = (i + 1) * sliceAngle` (`largeArcFlag = sliceAngle > 180 ? 1 : 0`) with subtle `#3b3831` divider stroke (`strokeWidth={1.25}`).
     - When `!isSpinning && highlightedIndex === i`: apply subtle warm highlight stroke or emphasis so the winning wedge stands out cleanly.
   - **Radial `<text>` labels along slice bisectors:**
     - Bisector `midAngle = (i + 0.5) * sliceAngle`.
     - Position label at radius `labelR = 112` along `midAngle`.
     - Rotate text around `(lx, ly)` by `midAngle < 180 ? midAngle - 90 : midAngle + 90` with `textAnchor="middle"` and `dominantBaseline="central"` so labels radiate outward and remain legible on both halves of the wheel.
     - Adaptive font size & truncation based on `items.length` (e.g., `13px` / `maxChars = 18` for `<= 6`, `11.5px` / `maxChars = 15` for `7..10`, `10px` / `maxChars = 12` for `11..16`), using `truncateWheelLabel`.
   - **Stationary Top Pointer (12 o'clock):**
     - Downward-pointing triangle (`#3b3831` fill with `#faf6ef` inner accent/stroke) overlapping the top rim at `x = 200`, clearly pointing into the winning slice.
   - **Stationary Center Medallion:**
     - Centered `#faf6ef` circle with `#3b3831` border (`r = 30`) and `Dice5` icon (`lucide-react`) in `#3b3831` (does NOT rotate with the wheel).
2. **Smooth Rotation & `onSpinComplete` Lifecycle:**
   - Rotate ONLY the wheel disc + slice labels group (`<g>` or wrapper) with `transform: rotate(${rotationDeg}deg)` and `transformOrigin: '200px 200px'` (or `50% 50%`).
   - Transition duration:
     - Normal motion: `isSpinning ? 'transform 4.2s cubic-bezier(0.12, 0.85, 0.18, 1)' : 'none'`.
     - Reduced motion (`window.matchMedia('(prefers-reduced-motion: reduce)').matches`): `0.05s linear` (or immediate completion via short `60ms` timeout).
   - Call `onSpinComplete` **exactly once per `spinKey`** when `isSpinning` is `true`: listen to `onTransitionEnd` (checking `e.propertyName === 'transform'`) with a safety fallback `setTimeout` (`4350ms` normal / `80ms` reduced motion) guarded by a `completedSpinKeyRef` so `onSpinComplete` never fires twice or gets stuck if a tab is backgrounded.

---

#### B. `src/components/RandomChoiceSlotReel.tsx` (NEW)

##### Frozen Props Interface
```ts
export interface SlotReelItem {
  id: string;
  label: string;
  subtitle?: string;
  localCoverSrc?: string;
  fallbackCoverSrc?: string;
}

export interface RandomChoiceSlotReelProps {
  strip: readonly SlotReelItem[];
  winnerSlotIndex: number;
  isSpinning: boolean;
  spinKey: number;
  onSpinComplete?: () => void;
}
```

##### Visual & Behavioral Requirements
1. **Matching Vintage Editorial Frame:**
   - Outer frame styled to match the wheel: `#3b3831` dark charcoal outer border (`border-[6px] border-[#3b3831]`), inner `#e8dec8` cream bezel (`ring-2 ring-inset ring-[#e8dec8]`), `rounded-3xl`, `bg-[#faf6ef]`, `w-full max-w-[420px] mx-auto`.
2. **5-Row Viewport Geometry:**
   - `ROW_HEIGHT = 56` (`56px` per row), `VISIBLE_ROWS = 5`, viewport height = `280px` (`h-[280px] overflow-hidden relative`).
   - Center row is row index `2` (vertical offset `2 * 56 = 112px` from top of viewport).
   - **Target `translateY` calculation:**
     - To center `strip[winnerSlotIndex]` in row 2 of the viewport: `targetTranslateY = -(winnerSlotIndex - 2) * ROW_HEIGHT`.
     - Idle / pre-spin initial offset: `0` (or `-(Math.min(2, Math.max(0, strip.length - 1)) - 2) * ROW_HEIGHT = 0`), then on `isSpinning` with a new `spinKey`, trigger CSS transition from `0px` (on the initial frame via `requestAnimationFrame` / double-rAF so the browser commits the start position before transitioning) to `targetTranslateY`.
3. **Row Rendering:**
   - Each row (`h-[56px] px-4 flex items-center gap-3 border-b border-[#e8dec8]/70`):
     - Left vertical palette accent bar (`w-1.5 h-8 rounded-full shrink-0`) colored cyclically from `WHEEL_PALETTE[idx % WHEEL_PALETTE.length].bg`.
     - Optional miniature cover (`w-8 h-10 rounded-md overflow-hidden bg-stone-200/70 shrink-0`) rendered with `<CoverImage localSrc={row.localCoverSrc} fallbackSrc={row.fallbackCoverSrc} alt={row.label} className="w-full h-full object-cover" loading="eager" />` when `row.localCoverSrc || row.fallbackCoverSrc` is present.
     - Title (`text-sm font-semibold text-[#2d2a26] truncate`) and optional `subtitle` (`text-xs text-stone-500 truncate`).
4. **Overlays & Selection Band:**
   - Top & bottom cream gradient fade masks (`pointer-events-none`, `from-[#faf6ef] to-transparent`, height ~`84px`) so upper/lower rows recede softly.
   - Highlighted center selection band (`top-[112px] h-[56px]`, `border-y-2 border-[#3b3831]/80 bg-amber-50/35 pointer-events-none`) with inward-pointing `#3b3831` triangular pointers on both the left and right edges.
5. **Smooth Deceleration & `onSpinComplete` Lifecycle:**
   - Normal motion: `transform 4.0s cubic-bezier(0.12, 0.88, 0.2, 1)`.
   - Reduced motion (`prefers-reduced-motion: reduce`): jump to `targetTranslateY` with `60ms` completion timer.
   - Fire `onSpinComplete` **exactly once per `spinKey`** via `onTransitionEnd` (`propertyName === 'transform'`) + `4150ms` safety fallback timer guarded by `completedSpinKeyRef`.

---

### 14.5 Modal & Workspace Integration — Slice C

#### A. `src/components/RandomPickerModal.tsx` (NEW)

##### Props Interface
```ts
export interface RandomPickerInitialFilters {
  q: string;
  fieldFilters: Record<string, string>;
  statusUserId: string;
  statusLabelId: string;
}

export interface RandomPickerModalProps {
  collection: CollectionDetail;
  initialItems: readonly CollectionItem[];
  initialFacets: Record<string, string[]>;
  initialFilters: RandomPickerInitialFilters;
  onClose: () => void;
  onOpenItem: (item: CollectionItem) => void;
}
```

##### Required Behavior & UI
1. **Warm Editorial Modal Shell:**
   - Backdrop `fixed inset-0 z-50 bg-stone-950/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4`.
   - Modal panel: `role="dialog"`, `aria-modal="true"`, `aria-labelledby="random-picker-title"`, warm cream surface `bg-[#faf7f2] border border-[#e6dccb] rounded-3xl shadow-2xl w-full max-w-xl max-h-[92vh] overflow-y-auto`.
   - Header: `font-editorial` title **`Choice Wheel`** (`id="random-picker-title"`), collection name subtitle (e.g., `Pick something at random from {collection.name}`), and close `X` button (`aria-label="Close Choice Wheel"`).
   - Dismissible via `Escape` key or backdrop click (disabled or cleanly cancels pending spin timers on unmount).
2. **Independent In-Modal Filtering (Zero Initial Flicker):**
   - Initialize `modalQuery`, `modalFieldFilters`, `modalStatusUserId`, `modalStatusLabelId` from `initialFilters`, and seed `poolItems` immediately from `initialItems` and `facets` from `initialFacets` so the wheel/reel renders on frame 1 with zero loading flash.
   - Collapsible **Filters** toggle row inside the modal (collapsed by default, showing active filter count badge if any filters are active).
   - When expanded, shows:
     - In-modal search input (`q`),
     - Filterable collection field `<select>` dropdowns (identical options logic to `CollectionWorkspace`: boolean `Yes`/`No`, `facets[fieldKey]`, or `field.options`),
     - Status member & status label `<select>` dropdowns (only when `collection.statusTrackingEnabled && collection.statusLabels.length > 0 && collection.trackedMembers.length > 0` — automatically hidden for read-only Guests since `trackedMembers` is empty),
     - `Reset` button when any filter is active.
   - Whenever modal filters change (debounced `200ms` for search input, immediate for `<select>`), query `GET /api/collections/${collection.id}/items?...&pageSize=500` via `apiRequest<ItemsResponse>` with stale-request guard (`reqIdRef`).
   - Show an inline `role="alert"` error banner if the request fails without wiping existing controls.
3. **Session Exclusions (`excludedIds`):**
   - Maintain `excludedIds: Set<string>` in modal state.
   - `eligibleItems = poolItems.filter((it) => !excludedIds.has(it.id))`.
   - When `excludedIds.size > 0`, display a compact pill (`{excludedIds.size} excluded · Restore all`) that clears `excludedIds` and resets winner state.
   - Note: Changing in-modal filters resets `winner` and cancels any active spin, while keeping or optionally preserving `excludedIds` (resetting `winner` to `null` ensures stale winners from previous filters are never displayed).
4. **Adaptive Wheel vs. Slot Reel Stage:**
   - Compute `mode = getPickerMode(eligibleItems.length)` (`<= 16` → `'wheel'`, `> 16` → `'slot'`).
   - Resolve `titleField = getPrimaryTitleField(collection.fields)` and `coverField = getCoverField(collection.fields)`.
   - **Empty pool state (`eligibleItems.length === 0`):**
     - Show a friendly empty message (`No matching items to pick from`) with quick action buttons (`Restore excluded items` if `excludedIds.size > 0` and/or `Clear filters` if filters are active).
   - **Wheel mode (`mode === 'wheel'`):**
     - Map `eligibleItems` to `WheelSliceItem[]` using `getItemDisplayTitle(item, titleField)`.
     - Maintain `wheelRotationDeg` (`0` initially), `spinKey`, `isSpinning`, `pendingWinner`, `winner`, `winnerIndex`.
     - On **SPIN**:
       1. `const idx = pickRandomIndex(eligibleItems.length);`
       2. `const extraSpins = 5 + pickRandomIndex(3);` (5, 6, or 7 full rotations).
       3. `const jitter = (Math.random() - 0.5) * 0.6;` (`[-0.3, 0.3]`).
       4. `const nextRot = computeWheelTargetRotation(wheelRotationDeg, idx, eligibleItems.length, extraSpins, jitter);`
       5. Set `winner = null`, `pendingWinner = eligibleItems[idx]`, `winnerIndex = idx`, `wheelRotationDeg = nextRot`, `spinKey += 1`, `isSpinning = true`.
     - On `onSpinComplete`: set `isSpinning = false`, `winner = pendingWinner`.
   - **Slot mode (`mode === 'slot'`):**
     - Maintain `slotStrip: SlotReelItem[]` (initialized from `eligibleItems` preview when idle so the reel always looks populated before the first spin), `slotWinnerIndex`, `spinKey`, `isSpinning`, `pendingWinner`, `winner`.
     - Helper maps each `CollectionItem` to `SlotReelItem` (`id`, `label: getItemDisplayTitle(item, titleField)`, optional `subtitle` from first non-title `showOnCard` text field, `localCoverSrc: coverField ? item.localImages?.[coverField.fieldKey] : undefined`, `fallbackCoverSrc: coverField && typeof item.data[coverField.fieldKey] === 'string' ? item.data[coverField.fieldKey] : undefined`).
     - On **SPIN**:
       1. `const idx = pickRandomIndex(eligibleItems.length);`
       2. `const { strip, winnerSlotIndex } = buildSlotReelStrip(eligibleItems, idx);`
       3. Set `winner = null`, `pendingWinner = eligibleItems[idx]`, `slotStrip = strip.map(toSlotReelItem)`, `slotWinnerIndex = winnerSlotIndex`, `spinKey += 1`, `isSpinning = true`.
     - On `onSpinComplete`: set `isSpinning = false`, `winner = pendingWinner`.
5. **Primary SPIN CTA & Pool Caption:**
   - Dark charcoal pill button (`bg-[#2d2a26] hover:bg-[#1f1d1a] disabled:opacity-50 text-[#faf6ef] rounded-full px-10 py-3 text-sm font-bold tracking-[0.18em] uppercase shadow-md cursor-pointer`) reading **`SPIN`** (or **`SPINNING...`** while `isSpinning`), disabled when `isSpinning || eligibleItems.length === 0 || loadingPool`.
   - Caption beneath button:
     - When unfiltered & no exclusions: `Random pick from {eligibleItems.length} {eligibleItems.length === 1 ? 'item' : 'items'}` (plus `(slot reel)` subtle indicator when `mode === 'slot'`).
     - When filtered or excluded: `Random pick from {eligibleItems.length} of {collection.itemCount} items`.
6. **Winner Result Card (shown when `!isSpinning && winner`):**
   - Warm white card (`bg-white border border-[#e6dccb] rounded-2xl p-4 shadow-sm`) displaying:
     - Optional cover thumbnail (`CoverImage`, `w-14 h-20 rounded-xl object-cover shrink-0`),
     - Title (`font-editorial text-xl font-semibold text-stone-900`),
     - Up to 3 `showOnCard` metadata chips (excluding `titleField`, `coverField`, `image`, and `currency` fields, formatted via `formatFieldValue` and skipping empty values),
     - Action buttons:
       - **`Open Item`** (primary dark charcoal button): calls `onOpenItem(winner)`.
       - **`Spin Again`** (secondary stone button): immediately triggers a new spin on the current `eligibleItems` (disabled if `eligibleItems.length === 0`).
       - **`Exclude & Spin Again`** (secondary outline button, shown when `eligibleItems.length > 1`): adds `winner.id` to `excludedIds` and immediately starts a new spin on the remaining `eligibleItems.filter((it) => it.id !== winner.id)`.

---

#### B. `src/components/CollectionWorkspace.tsx` (MODIFY)

1. Import `Dices` from `'lucide-react'` and `RandomPickerModal` from `'./RandomPickerModal'`.
2. Add state:
   ```ts
   const [pickerOpen, setPickerOpen] = useState(false);
   ```
3. Reset `setPickerOpen(false)` inside the `collectionId` change reset `useEffect` (alongside `setModalItem(undefined)` and `setFiltersOpen(false)`).
4. Compute total collection item count:
   ```ts
   const totalCollectionItems = itemsData?.totalUnfiltered ?? collection.itemCount;
   ```
5. **Compact Toolbar Button (`Random`):**
   - In the single-row toolbar's right controls group (right next to the `Filters` button and Grid/List toggle), render whenever `totalCollectionItems > 0` (for **both** editors AND read-only Guests):
     ```tsx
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
     ```
   - Keeping the text label `hidden sm:inline` ensures the compact single-row toolbar still fits cleanly on `390px` mobile viewports with zero horizontal overflow.
6. **Render `<RandomPickerModal />`:**
   ```tsx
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
   ```

---

### 14.6 Security & Privacy Invariants

1. **Guest Read-Only Compliance:** The entire Random Picker feature performs **only `GET`** requests (`GET /api/collections/:id/items`). It never mutates database state, so read-only Guests can spin the wheel/slot reel freely without triggering `enforceGuestReadOnly` (`403`).
2. **Guest Hidden-Field & Search-Oracle Protection:**
   - All in-modal filter requests go through `GET /api/collections/:id/items`, which strips `hiddenFromGuests` fields, strips `memberStatuses`/`trackedMembers`, and restricts search/filter matching strictly to visible fields.
   - `RandomPickerModal` renders only `collection.fields` (already filtered for Guests by `GET /api/collections/:id`), hides member/status filters when `collection.trackedMembers.length === 0`, and never exposes hidden field values on wheel slices, slot rows, or winner metadata chips.
3. **Cover URL Safety:** All cover thumbnails in `RandomChoiceSlotReel` and `RandomPickerModal` use the existing `<CoverImage />` component (`referrerPolicy="no-referrer"`, local volume cache first with safe fallback).
4. **XSS Safety:** All item titles and metadata values are rendered as plain React/SVG text nodes (no `dangerouslySetInnerHTML`).

---

### 14.7 Edge Cases

1. **Empty Collection (`totalCollectionItems === 0`):** The **Random** toolbar button is hidden cleanly.
2. **Single Eligible Item (`eligibleItems.length === 1`):**
   - `getPickerMode(1)` returns `'wheel'`.
   - `RandomChoiceWheel` renders a full `<circle>` (no degenerate SVG arc path) with the single item's label, spins cleanly, lands on index `0`, and reveals the winner. `Exclude & Spin Again` is hidden when `eligibleItems.length <= 1`.
3. **Boundary Between Wheel & Slot (`16` vs `17` items):**
   - Exactly `16` eligible items → `'wheel'`; `17` eligible items → `'slot'`.
   - Excluding 1 item from a `17`-item pool via **Exclude & Spin Again** transitions cleanly to the `16`-item `'wheel'` mode on the next spin!
4. **Adjacent & Wrap-Around Slice Colors (`count = 7`, `count = 13`):**
   - `getWheelSliceColors` ensures slice `count - 1` never shares a color with slice `0` or slice `count - 2`.
5. **All Items Excluded or Filter Matches 0 Items:**
   - `SPIN` button is disabled, empty-pool card offers **Restore excluded items** / **Clear filters**.
6. **Reduced Motion (`prefers-reduced-motion: reduce`):**
   - Both `RandomChoiceWheel` and `RandomChoiceSlotReel` complete spins nearly instantaneously without prolonged spinning animations and still invoke `onSpinComplete` reliably.
7. **Collection Switch or Modal Close Mid-Spin:**
   - Switching collections resets `pickerOpen` to `false`; unmounting cancels any pending fallback timers so `onSpinComplete` never fires on an unmounted component.
8. **Items With Missing Title Field or Long Multilingual Titles:**
   - `getItemDisplayTitle` falls back to `'Untitled Item'`; `truncateWheelLabel` trims and appends `…` cleanly for Cyrillic, Latin, and numeric titles.

---

### 14.8 Testable Acceptance Criteria

#### Automated Verification
1. **`npm run lint`** passes with zero TypeScript errors (`"strict": true`).
2. **`npm test`** passes including all new tests in `tests/unit/randomPicker.test.ts` covering every exported function in `src/lib/randomPicker.ts`:
   - `WHEEL_MAX_ITEMS === 16` and `WHEEL_PALETTE` length `6` with valid `{ bg, text }` pairs.
   - `getPickerMode`: `0`, `1`, `16` → `'wheel'`; `17`, `100` → `'slot'`.
   - `getWheelSliceColors`: `0` → `[]`, `1` → 1 color, and for every `count` from `2` to `16` (explicitly including `7` and `13`), no two adjacent slices share a color AND slice `count - 1` does not match slice `0`.
   - `pickRandomIndex`: `<= 0` → `-1`; `1` → `0`; deterministic injectable `random` covers `0`, middle, `count - 1`, and clamps out-of-range values; default crypto/random path always returns integer in `[0, count - 1]`.
   - `computeWheelTargetRotation`: monotonically increases across consecutive spins; for every `sliceCount ∈ [1, 2, 3, 6, 7, 12, 16]`, every `winnerIndex ∈ [0, sliceCount - 1]`, and jitter values `[-0.5, -0.3, 0, 0.3, 0.5]`, the resulting `localAngleAtPointer` resolves strictly to `winnerIndex` and stays at least `0.19 * sliceAngle` away from slice boundaries.
   - `buildSlotReelStrip`: empty items → `{ strip: [], winnerSlotIndex: -1 }`; single item → all slots equal `items[0]`; `items.length === 2` and `items.length >= 3` → default length `42`, `winnerSlotIndex === 36`, `strip[36] === items[winnerIndex]`, and strictly zero back-to-back duplicates across the entire strip; custom `totalSlots`/`targetIndex` respected.
   - `truncateWheelLabel`: trims whitespace, returns unchanged when `<= maxChars`, appends `…` within `maxChars` when longer, handles empty strings.
   - `getItemDisplayTitle`: returns trimmed title field value, falls back to `'Untitled Item'` when `titleField` is `null` or value is missing/blank.
3. **`npm run build`** succeeds cleanly (both Vite client bundle and `dist/server.cjs`).
4. **PostgreSQL 16 Integration Suite** (`TEST_DATABASE_URL=... node --test 'tests/integration/api.integration.mjs'`) passes with zero regressions.

#### End-to-End UI Verification (Desktop `>= 1280px` & Mobile `~390×844`)
5. **Wheel Mode (`<= 16` items):**
   - Opening a collection with `1..16` items shows the **Random** (`Dices`) toolbar button without overflowing the toolbar on mobile or desktop.
   - Clicking **Random** opens the warm cream **Choice Wheel** modal showing the vintage SVG wheel with non-adjacent slice colors, top pointer, and center `Dice5` medallion.
   - Clicking **SPIN** smoothly rotates the wheel, lands with the winning slice squarely under the 12 o'clock pointer, and displays the winner card with **Open Item**, **Spin Again**, and **Exclude & Spin Again**.
   - Clicking **Exclude & Spin Again** excludes the previous winner, shows the excluded-count restore pill, and spins again; clicking **Open Item** closes the picker and opens `DynamicItemModal` for that exact item.
6. **Slot Reel Mode (`> 16` items):**
   - Opening a collection with `> 16` items (or clearing filters to exceed 16 items) renders the vintage-framed 5-row vertical slot reel; clicking **SPIN** smoothly decelerates and centers the winning item between the left/right pointers and displays the matching winner card.
7. **In-Modal Filters & Guest Access:**
   - Expanding the in-modal Filters drawer and filtering by a field or search query updates the eligible pool count and switches between Wheel and Slot modes dynamically.
   - A read-only Guest sees the **Random** button, can spin and open items read-only, and never sees hidden fields or member/status filters.
