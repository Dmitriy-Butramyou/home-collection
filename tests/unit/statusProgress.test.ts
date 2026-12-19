import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStatusOverview,
  getSecondarySubtitle,
  reorderList,
  resolveStatusRoles,
  resolveWorkspaceStatusDisplayState,
  sortCollectionsForTabs,
} from '../../src/lib/statusProgress';
import {
  getCachedCollectionDetail,
  getCachedDefaultItems,
  invalidateCachedDefaultItems,
  invalidateWorkspaceCache,
  setCachedCollectionDetail,
  setCachedDefaultItems,
} from '../../src/lib/workspaceCache';
import type {
  CollectionDetail,
  CollectionField,
  CollectionItem,
  ItemsResponse,
  StatusLabel,
  TrackedMember,
} from '../../src/types';

function makeLabel(
  id: string,
  label: string,
  sortOrder: number,
  opts: Partial<Pick<StatusLabel, 'isDefault' | 'tracksCompletionDate' | 'color'>> = {}
): StatusLabel {
  return {
    id,
    label,
    color: opts.color ?? 'stone',
    isDefault: opts.isDefault ?? false,
    tracksCompletionDate: opts.tracksCompletionDate ?? false,
    sortOrder,
  };
}

function makeItem(
  id: string,
  opts: {
    data?: Record<string, unknown>;
    updatedAt?: string;
    createdAt?: string;
    memberStatuses?: CollectionItem['memberStatuses'];
  } = {}
): CollectionItem {
  return {
    id,
    collectionId: 'col-1',
    data: opts.data ?? { name: `Item ${id}` },
    memberStatuses: opts.memberStatuses ?? [],
    createdBy: 'u1',
    createdAt: opts.createdAt ?? '2026-01-01T00:00:00.000Z',
    updatedAt: opts.updatedAt ?? '2026-01-01T00:00:00.000Z',
  };
}

describe('statusProgress helpers', () => {
  describe('resolveStatusRoles', () => {
    it('returns all nulls for empty labels', () => {
      assert.deepEqual(resolveStatusRoles([]), {
        backlogLabel: null,
        inProgressLabel: null,
        completedLabel: null,
      });
    });

    it('resolves Not Read / Reading / Finished', () => {
      const labels = [
        makeLabel('l1', 'Not Read', 0, { isDefault: true }),
        makeLabel('l2', 'Reading', 1, { color: 'amber' }),
        makeLabel('l3', 'Finished', 2, { color: 'emerald', tracksCompletionDate: true }),
      ];
      const roles = resolveStatusRoles(labels);
      assert.equal(roles.backlogLabel?.id, 'l1');
      assert.equal(roles.inProgressLabel?.id, 'l2');
      assert.equal(roles.completedLabel?.id, 'l3');
    });

    it('resolves Not Read / Reading Now / Finished even when passed unsorted', () => {
      const labels = [
        makeLabel('l3', 'Finished', 2, { color: 'emerald', tracksCompletionDate: true }),
        makeLabel('l1', 'Not Read', 0, { isDefault: true }),
        makeLabel('l2', 'Reading Now', 1, { color: 'amber' }),
      ];
      const roles = resolveStatusRoles(labels);
      assert.equal(roles.backlogLabel?.id, 'l1');
      assert.equal(roles.inProgressLabel?.id, 'l2');
      assert.equal(roles.completedLabel?.id, 'l3');
    });

    it('resolves To Watch / Watching / Watched', () => {
      const labels = [
        makeLabel('l1', 'To Watch', 0, { isDefault: true }),
        makeLabel('l2', 'Watching', 1, { color: 'amber' }),
        makeLabel('l3', 'Watched', 2, { color: 'emerald', tracksCompletionDate: true }),
      ];
      const roles = resolveStatusRoles(labels);
      assert.equal(roles.backlogLabel?.id, 'l1');
      assert.equal(roles.inProgressLabel?.id, 'l2');
      assert.equal(roles.completedLabel?.id, 'l3');
    });

    it('resolves 2-label Unplayed / Spun with inProgressLabel as null', () => {
      const labels = [
        makeLabel('l1', 'Unplayed', 0, { isDefault: true }),
        makeLabel('l2', 'Spun', 1, { color: 'emerald', tracksCompletionDate: true }),
      ];
      const roles = resolveStatusRoles(labels);
      assert.equal(roles.backlogLabel?.id, 'l1');
      assert.equal(roles.inProgressLabel, null);
      assert.equal(roles.completedLabel?.id, 'l2');
    });

    it('resolves 4-label collection while preserving On Hold outside in-progress', () => {
      const labels = [
        makeLabel('l1', 'Not Read', 0, { isDefault: true }),
        makeLabel('l2', 'On Hold', 1, { color: 'rose' }),
        makeLabel('l3', 'Reading', 2, { color: 'amber' }),
        makeLabel('l4', 'Finished', 3, { color: 'emerald', tracksCompletionDate: true }),
      ];
      const roles = resolveStatusRoles(labels);
      assert.equal(roles.backlogLabel?.id, 'l1');
      assert.equal(roles.inProgressLabel?.id, 'l3');
      assert.equal(roles.completedLabel?.id, 'l4');
    });

    it('resolves custom collections without tracksCompletionDate and never misclassifies negative backlog labels', () => {
      const noCompletionDateLabels = [
        makeLabel('c1', 'Not Watched', 0, { isDefault: true }),
        makeLabel('c2', 'In Progress', 1),
        makeLabel('c3', 'Archived', 2),
      ];
      const roles = resolveStatusRoles(noCompletionDateLabels);
      assert.equal(roles.backlogLabel?.id, 'c1');
      assert.equal(roles.inProgressLabel?.id, 'c2');
      assert.equal(roles.completedLabel?.id, 'c3');

      const singleLabel = [makeLabel('only', 'Not Read', 0, { isDefault: true })];
      const singleRoles = resolveStatusRoles(singleLabel);
      assert.equal(singleRoles.completedLabel, null);
      assert.equal(singleRoles.backlogLabel?.id, 'only');
      assert.equal(singleRoles.inProgressLabel, null);
    });
  });

  describe('buildStatusOverview', () => {
    const labels = [
      makeLabel('backlog', 'Not Read', 0, { isDefault: true }),
      makeLabel('reading', 'Reading Now', 1, { color: 'amber' }),
      makeLabel('done', 'Finished', 2, { color: 'emerald', tracksCompletionDate: true }),
      makeLabel('hold', 'On Hold', 3, { color: 'rose' }),
    ];

    const members: TrackedMember[] = [
      { id: 'u1', username: 'alice', displayName: 'Alice' },
      { id: 'u2', username: 'bob', displayName: 'Bob' },
    ];

    it('computes unfiltered per-member counts, defaults unset statuses, orders inProgressItems by updatedAt DESC, and enforces cap', () => {
      const items: CollectionItem[] = [
        makeItem('i1', {
          updatedAt: '2026-01-05T00:00:00.000Z',
          memberStatuses: [
            {
              userId: 'u1',
              username: 'alice',
              displayName: 'Alice',
              statusLabelId: 'reading',
              statusLabel: 'Reading Now',
              statusColor: 'amber',
              tracksCompletionDate: false,
              completedAt: null,
              updatedAt: '2026-02-01T10:00:00.000Z',
            },
            {
              userId: 'u2',
              username: 'bob',
              displayName: 'Bob',
              statusLabelId: 'done',
              statusLabel: 'Finished',
              statusColor: 'emerald',
              tracksCompletionDate: true,
              completedAt: '2026-02-01',
              updatedAt: '2026-02-01T11:00:00.000Z',
            },
          ],
        }),
        makeItem('i2', {
          updatedAt: '2026-01-02T00:00:00.000Z',
          memberStatuses: [
            {
              userId: 'u1',
              username: 'alice',
              displayName: 'Alice',
              statusLabelId: 'reading',
              statusLabel: 'Reading Now',
              statusColor: 'amber',
              tracksCompletionDate: false,
              completedAt: null,
              updatedAt: '2026-02-05T10:00:00.000Z',
            },
          ],
        }),
        makeItem('i3', {
          updatedAt: '2026-01-03T00:00:00.000Z',
          memberStatuses: [
            {
              userId: 'u1',
              username: 'alice',
              displayName: 'Alice',
              statusLabelId: 'reading',
              statusLabel: 'Reading Now',
              statusColor: 'amber',
              tracksCompletionDate: false,
              completedAt: null,
              updatedAt: '2026-02-03T10:00:00.000Z',
            },
          ],
        }),
        makeItem('i4', {
          // No memberStatuses entries -> falls back to default label ('backlog') for both users
          memberStatuses: [],
        }),
        makeItem('i5', {
          memberStatuses: [
            {
              userId: 'u1',
              username: 'alice',
              displayName: 'Alice',
              statusLabelId: 'hold',
              statusLabel: 'On Hold',
              statusColor: 'rose',
              tracksCompletionDate: false,
              completedAt: null,
              updatedAt: '2026-02-04T10:00:00.000Z',
            },
          ],
        }),
      ];

      const overview = buildStatusOverview(items, members, labels, 2);
      assert.equal(overview.backlogLabelId, 'backlog');
      assert.equal(overview.inProgressLabelId, 'reading');
      assert.equal(overview.completedLabelId, 'done');
      assert.equal(overview.members.length, 2);

      const alice = overview.members[0];
      assert.equal(alice.totalItems, 5);
      assert.deepEqual(alice.countsByLabelId, {
        backlog: 1,
        reading: 3,
        done: 0,
        hold: 1,
      });
      // Ordered by status updatedAt DESC and capped at 2
      assert.deepEqual(
        alice.inProgressItems.map((it) => it.id),
        ['i2', 'i3']
      );

      const bob = overview.members[1];
      assert.equal(bob.totalItems, 5);
      assert.deepEqual(bob.countsByLabelId, {
        backlog: 4,
        reading: 0,
        done: 1,
        hold: 0,
      });
      assert.deepEqual(bob.inProgressItems, []);
    });
  });

  describe('sortCollectionsForTabs', () => {
    it('places saved tabSortOrder ASC before unsaved items while preserving relative order and not mutating input', () => {
      const input = [
        { id: 'unsaved-1', tabSortOrder: null },
        { id: 'saved-2', tabSortOrder: 2 },
        { id: 'unsaved-2', tabSortOrder: undefined },
        { id: 'saved-0-a', tabSortOrder: 0 },
        { id: 'saved-0-b', tabSortOrder: 0 },
        { id: 'saved-1', tabSortOrder: 1 },
      ];
      const snapshot = input.map((c) => c.id);

      const sorted = sortCollectionsForTabs(input);
      assert.deepEqual(
        sorted.map((c) => c.id),
        ['saved-0-a', 'saved-0-b', 'saved-1', 'saved-2', 'unsaved-1', 'unsaved-2']
      );
      assert.deepEqual(
        input.map((c) => c.id),
        snapshot
      );
    });
  });

  describe('getSecondarySubtitle', () => {
    const fields: CollectionField[] = [
      {
        fieldKey: 'name',
        label: 'Title',
        fieldType: 'text',
        options: [],
        isRequired: true,
        hiddenFromGuests: false,
        showOnCard: true,
        isFilterable: false,
        sortOrder: 0,
      },
      {
        fieldKey: 'cover',
        label: 'Cover',
        fieldType: 'image',
        options: [],
        isRequired: false,
        hiddenFromGuests: false,
        showOnCard: true,
        isFilterable: false,
        sortOrder: 1,
      },
      {
        fieldKey: 'author',
        label: 'Author',
        fieldType: 'text',
        options: [],
        isRequired: false,
        hiddenFromGuests: false,
        showOnCard: true,
        isFilterable: true,
        sortOrder: 2,
      },
      {
        fieldKey: 'publisher',
        label: 'Publisher',
        fieldType: 'text',
        options: [],
        isRequired: false,
        hiddenFromGuests: false,
        showOnCard: true,
        isFilterable: false,
        sortOrder: 3,
      },
      {
        fieldKey: 'genre',
        label: 'Genre',
        fieldType: 'select',
        options: ['Sci-Fi', 'Fantasy'],
        isRequired: false,
        hiddenFromGuests: false,
        showOnCard: true,
        isFilterable: true,
        sortOrder: 4,
      },
      {
        fieldKey: 'edition',
        label: 'Edition',
        fieldType: 'text',
        options: [],
        isRequired: false,
        hiddenFromGuests: false,
        showOnCard: true,
        isFilterable: false,
        sortOrder: 5,
      },
    ];

    it('prefers priority keys in order (author > artist_or_band > publisher > genre > group)', () => {
      assert.equal(
        getSecondarySubtitle(
          { data: { name: 'Dune', author: ' Frank Herbert ', publisher: 'Chilton', genre: 'Sci-Fi' } },
          fields,
          'name'
        ),
        'Frank Herbert'
      );

      assert.equal(
        getSecondarySubtitle(
          { data: { name: 'Dune', author: '   ', publisher: 'Chilton', genre: 'Sci-Fi' } },
          fields,
          'name'
        ),
        'Chilton'
      );

      assert.equal(
        getSecondarySubtitle(
          { data: { name: 'Dune', genre: 'Sci-Fi', edition: '1st' } },
          fields,
          'name'
        ),
        'Sci-Fi'
      );
    });

    it('falls back to first non-title text or select field and ignores images', () => {
      assert.equal(
        getSecondarySubtitle(
          { data: { name: 'Dune', cover: 'https://example.com/c.jpg', edition: 'Hardcover' } },
          fields,
          'name'
        ),
        'Hardcover'
      );

      assert.equal(
        getSecondarySubtitle(
          { data: { name: 'Dune', cover: 'https://example.com/c.jpg' } },
          fields,
          'name'
        ),
        null
      );
    });

    it('skips priority key if it is the titleFieldKey', () => {
      assert.equal(
        getSecondarySubtitle(
          { data: { author: 'Frank Herbert', publisher: 'Chilton' } },
          fields,
          'author'
        ),
        'Chilton'
      );
    });
  });

  describe('reorderList', () => {
    it('moves last item to first position and reorders step-by-step to target order', () => {
      const initial = ['Board Games', 'Vinyl Records', 'Books Library'];
      const step1 = reorderList(initial, 2, 0);
      assert.deepEqual(step1, ['Books Library', 'Board Games', 'Vinyl Records']);

      const step2 = reorderList(step1, 2, 1);
      assert.deepEqual(step2, ['Books Library', 'Vinyl Records', 'Board Games']);

      // Input arrays are never mutated
      assert.deepEqual(initial, ['Board Games', 'Vinyl Records', 'Books Library']);
      assert.deepEqual(step1, ['Books Library', 'Board Games', 'Vinyl Records']);
    });

    it('moves first item to last position without mutating input', () => {
      const input = ['A', 'B', 'C'];
      const result = reorderList(input, 0, 2);
      assert.deepEqual(result, ['B', 'C', 'A']);
      assert.deepEqual(input, ['A', 'B', 'C']);
      assert.notEqual(result, input);
    });

    it('handles adjacent moves up (1 -> 0) and down (1 -> 2)', () => {
      const input = ['First', 'Second', 'Third'];
      assert.deepEqual(reorderList(input, 1, 0), ['Second', 'First', 'Third']);
      assert.deepEqual(reorderList(input, 1, 2), ['First', 'Third', 'Second']);
      assert.deepEqual(input, ['First', 'Second', 'Third']);
    });

    it('returns a new shallow-copied array on no-op and invalid indices', () => {
      const input = ['A', 'B', 'C'];
      const cases: Array<[number, number]> = [
        [1, 1], // same index
        [-1, 1], // negative fromIndex
        [0, -2], // negative toIndex
        [3, 0], // out-of-bounds fromIndex
        [0, 3], // out-of-bounds toIndex
        [0.5, 2], // non-integer fromIndex
        [0, 1.5], // non-integer toIndex
        [Number.NaN, 1], // NaN fromIndex
        [0, Number.NaN], // NaN toIndex
        [Number.POSITIVE_INFINITY, 1], // Infinity fromIndex
        [0, Number.NEGATIVE_INFINITY], // -Infinity toIndex
      ];

      for (const [fromIndex, toIndex] of cases) {
        const res = reorderList(input, fromIndex, toIndex);
        assert.deepEqual(res, input);
        assert.notEqual(res, input);
      }

      const empty: string[] = [];
      const emptyRes = reorderList(empty, 0, 0);
      assert.deepEqual(emptyRes, []);
      assert.notEqual(emptyRes, empty);
      assert.deepEqual(input, ['A', 'B', 'C']);
    });
  });

  describe('resolveWorkspaceStatusDisplayState', () => {
    const trackedCollection = {
      id: 'books-1',
      statusTrackingEnabled: true,
      statusLabels: [
        makeLabel('l1', 'Not Read', 0, { isDefault: true }),
        makeLabel('l2', 'Reading Now', 1),
        makeLabel('l3', 'Finished', 2, { tracksCompletionDate: true }),
      ],
      trackedMembers: [
        { id: 'u1', username: 'dima', displayName: 'Dima' },
        { id: 'u2', username: 'masha', displayName: 'Masha' },
      ],
    };

    const statusOverview = buildStatusOverview(
      [],
      trackedCollection.trackedMembers,
      trackedCollection.statusLabels
    );

    it('returns loading mode and hides standard summary pills while items are still loading', () => {
      const state = resolveWorkspaceStatusDisplayState({
        collection: trackedCollection,
        collectionId: 'books-1',
        itemsData: null,
        loadingItems: true,
      });

      assert.deepEqual(state, {
        expectsStatusDashboard: true,
        statusDashboardMode: 'loading',
        showStandardSummaryPills: false,
      });
    });

    it('returns ready mode and hides standard summary pills once statusOverview arrives', () => {
      const state = resolveWorkspaceStatusDisplayState({
        collection: trackedCollection,
        collectionId: 'books-1',
        itemsData: { statusOverview },
        loadingItems: false,
      });

      assert.deepEqual(state, {
        expectsStatusDashboard: true,
        statusDashboardMode: 'ready',
        showStandardSummaryPills: false,
      });
    });

    it('returns hidden mode and shows standard summary pills for non-tracked or Guest collections', () => {
      const guestOrPlainCollection = {
        id: 'vinyl-1',
        statusTrackingEnabled: false,
        statusLabels: [],
        trackedMembers: [],
      };

      const state = resolveWorkspaceStatusDisplayState({
        collection: guestOrPlainCollection,
        collectionId: 'vinyl-1',
        itemsData: null,
        loadingItems: true,
      });

      assert.deepEqual(state, {
        expectsStatusDashboard: false,
        statusDashboardMode: 'hidden',
        showStandardSummaryPills: true,
      });
    });

    it('falls back to standard summary pills if items loading fails (itemsData null, loadingItems false)', () => {
      const state = resolveWorkspaceStatusDisplayState({
        collection: trackedCollection,
        collectionId: 'books-1',
        itemsData: null,
        loadingItems: false,
      });

      assert.deepEqual(state, {
        expectsStatusDashboard: true,
        statusDashboardMode: 'hidden',
        showStandardSummaryPills: true,
      });
    });

    it('treats mismatched collection.id as hidden to avoid stale cross-tab rendering', () => {
      const state = resolveWorkspaceStatusDisplayState({
        collection: trackedCollection,
        collectionId: 'other-col',
        itemsData: { statusOverview },
        loadingItems: false,
      });

      assert.deepEqual(state, {
        expectsStatusDashboard: false,
        statusDashboardMode: 'hidden',
        showStandardSummaryPills: true,
      });
    });
  });

  describe('workspaceCache', () => {
    it('stores, retrieves, partially invalidates, and clears collection detail and default items', () => {
      invalidateWorkspaceCache();

      const detail = {
        id: 'books-1',
        name: 'Books Library',
      } as CollectionDetail;
      const itemsRes = {
        items: [],
        total: 0,
        totalUnfiltered: 0,
        page: 1,
        pageSize: 500,
        facets: {},
        summary: { totalItems: 0, currencyFields: [] },
      } as ItemsResponse;

      assert.equal(getCachedCollectionDetail('books-1'), null);
      assert.equal(getCachedDefaultItems('books-1'), null);

      setCachedCollectionDetail('books-1', detail);
      setCachedDefaultItems('books-1', itemsRes);

      assert.equal(getCachedCollectionDetail('books-1'), detail);
      assert.equal(getCachedDefaultItems('books-1'), itemsRes);

      // Partial invalidation clears default items while preserving collection metadata
      invalidateCachedDefaultItems('books-1');
      assert.equal(getCachedCollectionDetail('books-1'), detail);
      assert.equal(getCachedDefaultItems('books-1'), null);

      // Per-collection invalidation removes the entry completely
      setCachedDefaultItems('books-1', itemsRes);
      setCachedCollectionDetail('vinyl-1', { id: 'vinyl-1', name: 'Vinyl' } as CollectionDetail);
      invalidateWorkspaceCache('books-1');
      assert.equal(getCachedCollectionDetail('books-1'), null);
      assert.equal(getCachedDefaultItems('books-1'), null);
      assert.equal(getCachedCollectionDetail('vinyl-1')?.name, 'Vinyl');

      // Full invalidation clears all sessions
      invalidateWorkspaceCache();
      assert.equal(getCachedCollectionDetail('vinyl-1'), null);
    });
  });
});

