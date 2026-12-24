import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLocalCollectionCsv,
  clearLocalGuestData,
  createLocalCollection,
  createLocalItem,
  deleteLocalCollection,
  deleteLocalItem,
  getLocalCollectionDetail,
  getLocalGuestCounts,
  handleLocalGuestRequest,
  isLocalGuestSessionActive,
  isSafeLocalImageUrl,
  listLocalCollectionSummaries,
  LocalGuestError,
  LOCAL_GUEST_USER_ID,
  markPendingMigrationFor,
  matchesPendingMigration,
  queryLocalItems,
  removeMigratedLocalCollection,
  setLocalGuestSessionActive,
  storeLocalUploadedImage,
  updateLocalCollection,
  updateLocalItem,
  updateLocalItemStatus,
} from '../../src/lib/localGuestStore';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  public throwQuotaOnSet = false;

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    if (this.throwQuotaOnSet) {
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
    this.map.set(key, value);
  }
}

describe('localGuestStore', () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    storage = new MemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });
  });

  it('tracks active local guest session flag separately from stored collections', () => {
    assert.equal(isLocalGuestSessionActive(), false);
    setLocalGuestSessionActive(true);
    assert.equal(isLocalGuestSessionActive(), true);
    setLocalGuestSessionActive(false);
    assert.equal(isLocalGuestSessionActive(), false);
  });

  it('supports full collection, item, status, search, filter, summary, and formula-safe CSV workflows in localStorage', async () => {
    const created = createLocalCollection({
      name: 'Local Books',
      description: 'Stored only in browser',
      icon: 'book-open',
      accentColor: 'amber',
      statusTrackingEnabled: true,
      statusTrackerName: 'Reading Status',
      fields: [
        {
          fieldKey: 'name',
          catalogKey: 'name',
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
          fieldKey: 'author',
          catalogKey: 'author',
          label: 'Author',
          fieldType: 'text',
          options: [],
          isRequired: false,
          hiddenFromGuests: false,
          showOnCard: true,
          isFilterable: true,
          sortOrder: 1,
        },
        {
          fieldKey: 'cover',
          catalogKey: 'cover',
          label: 'Cover',
          fieldType: 'image',
          options: [],
          isRequired: false,
          hiddenFromGuests: false,
          showOnCard: true,
          isFilterable: false,
          sortOrder: 2,
        },
        {
          fieldKey: 'price',
          catalogKey: 'price',
          label: 'Price',
          fieldType: 'currency',
          options: [],
          isRequired: false,
          hiddenFromGuests: false,
          showOnCard: true,
          isFilterable: false,
          sortOrder: 3,
        },
      ],
      statusLabels: [
        { label: 'Not Read', color: 'stone', isDefault: true, tracksCompletionDate: false, sortOrder: 0 },
        { label: 'Finished', color: 'emerald', isDefault: false, tracksCompletionDate: true, sortOrder: 1 },
      ],
    });

    assert.equal(listLocalCollectionSummaries().length, 1);
    assert.equal(getLocalCollectionDetail(created.id).canEdit, true);

    const tinyWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
    const uploaded = storeLocalUploadedImage(tinyWebp);
    assert.equal(uploaded.url, tinyWebp);

    const item1 = createLocalItem(created.id, {
      name: 'Dune',
      author: 'Frank Herbert',
      cover: uploaded.url,
      price: 25.5,
    });
    const item2 = createLocalItem(created.id, {
      name: '=FormulaAttack',
      author: 'Isaac Asimov',
      price: 14.5,
    });

    assert.equal(getLocalGuestCounts().collections, 1);
    assert.equal(getLocalGuestCounts().items, 2);

    const finishedLabel = created.statusLabels.find((l) => l.label === 'Finished')!;
    const statusRes = updateLocalItemStatus(created.id, item1.id, {
      userId: LOCAL_GUEST_USER_ID,
      statusLabelId: finishedLabel.id,
      completedAt: '2026-12-13',
    });
    assert.equal(statusRes.memberStatuses[0].statusLabel, 'Finished');
    assert.equal(statusRes.memberStatuses[0].completedAt, '2026-12-13');

    // Search + filter + currency summary
    const allRes = queryLocalItems(created.id, new URLSearchParams('sortBy=price&sortDir=desc'));
    assert.equal(allRes.total, 2);
    assert.equal(allRes.summary.currencyFields[0].total, 40);
    assert.equal(allRes.summary.currencyFields[0].average, 20);
    assert.deepEqual(allRes.facets.author, ['Frank Herbert', 'Isaac Asimov']);

    const filteredRes = queryLocalItems(
      created.id,
      new URLSearchParams(`q=herbert&statusLabelId=${finishedLabel.id}`)
    );
    assert.equal(filteredRes.total, 1);
    assert.equal(filteredRes.items[0].id, item1.id);

    // Formula-safe CSV export
    const csvOut = buildLocalCollectionCsv(created.id);
    assert.equal(csvOut.filename, 'Local Books.csv');
    assert.ok(csvOut.csv.includes("'=FormulaAttack"));
    assert.ok(csvOut.csv.includes('Finished'));

    // Update & delete item + collection via REST interceptor
    const updatedItem = updateLocalItem(created.id, item2.id, {
      name: 'Foundation',
      author: 'Isaac Asimov',
      price: 19,
    });
    assert.equal(updatedItem.data.name, 'Foundation');

    const updatedCol = updateLocalCollection(created.id, {
      name: 'Local Sci-Fi Books',
      description: 'Updated',
      icon: 'book-open',
      accentColor: 'amber',
      statusTrackingEnabled: true,
      statusTrackerName: 'Reading Status',
      fields: created.fields,
      statusLabels: created.statusLabels,
    });
    assert.equal(updatedCol.name, 'Local Sci-Fi Books');

    const restCols = await handleLocalGuestRequest<{ collections: unknown[] }>('/api/collections');
    assert.equal(restCols.collections.length, 1);

    deleteLocalItem(created.id, item2.id);
    assert.equal(getLocalGuestCounts().items, 1);

    deleteLocalCollection(created.id);
    assert.equal(getLocalGuestCounts().collections, 0);
  });

  it('rejects unsafe image URLs including SVG data URIs and javascript URIs', () => {
    assert.equal(isSafeLocalImageUrl('https://example.com/cover.jpg'), true);
    assert.equal(
      isSafeLocalImageUrl('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB'),
      true
    );
    assert.equal(
      isSafeLocalImageUrl('data:image/svg+xml;base64,PHN2Zz48c2NyaXB0Lz48L3N2Zz4='),
      false
    );
    assert.equal(isSafeLocalImageUrl('javascript:alert(1)'), false);
  });

  it('tags pending migration identity, matches on approved login, and clears migrated collections', () => {
    const col1 = createLocalCollection({
      name: 'Vinyls',
      fields: [{ fieldKey: 'name', label: 'Album', fieldType: 'text', isRequired: true }],
    });
    const col2 = createLocalCollection({
      name: 'Games',
      fields: [{ fieldKey: 'name', label: 'Game', fieldType: 'text', isRequired: true }],
    });

    markPendingMigrationFor({ email: 'NewUser@Example.com', username: 'newuser' });
    assert.equal(matchesPendingMigration({ email: 'newuser@example.com' }), true);
    assert.equal(matchesPendingMigration({ username: 'NEWUSER' }), true);
    assert.equal(matchesPendingMigration({ email: 'other@example.com', username: 'other' }), false);

    removeMigratedLocalCollection(col1.id);
    assert.equal(getLocalGuestCounts().collections, 1);

    removeMigratedLocalCollection(col2.id);
    assert.equal(getLocalGuestCounts().collections, 0);
    assert.equal(matchesPendingMigration({ username: 'newuser' }), false);

    clearLocalGuestData();
    assert.equal(getLocalGuestCounts().collections, 0);
  });

  it('raises a friendly 413 error when localStorage quota is exceeded', () => {
    storage.throwQuotaOnSet = true;
    assert.throws(
      () =>
        createLocalCollection({
          name: 'Too Big',
          fields: [{ fieldKey: 'name', label: 'Name', fieldType: 'text', isRequired: true }],
        }),
      (err: unknown) => err instanceof LocalGuestError && err.status === 413
    );
  });

  it('computes unfiltered statusOverview in queryLocalItems even when statusLabelId filter is active', () => {
    const col = createLocalCollection({
      name: 'Reading Shelf',
      statusTrackingEnabled: true,
      statusTrackerName: 'Reading Status',
      fields: [
        { fieldKey: 'name', label: 'Title', fieldType: 'text', isRequired: true },
        { fieldKey: 'author', label: 'Author', fieldType: 'text', isRequired: false },
      ],
      statusLabels: [
        { label: 'Not Read', color: 'stone', isDefault: true, tracksCompletionDate: false, sortOrder: 0 },
        { label: 'Reading Now', color: 'amber', isDefault: false, tracksCompletionDate: false, sortOrder: 1 },
        { label: 'Finished', color: 'emerald', isDefault: false, tracksCompletionDate: true, sortOrder: 2 },
      ],
    });

    const notRead = col.statusLabels.find((l) => l.label === 'Not Read')!;
    const reading = col.statusLabels.find((l) => l.label === 'Reading Now')!;
    const finished = col.statusLabels.find((l) => l.label === 'Finished')!;
    assert.ok(notRead.id);
    assert.ok(reading.id);
    assert.ok(finished.id);

    const b1 = createLocalItem(col.id, { name: 'Book 1', author: 'Author A' });
    const b2 = createLocalItem(col.id, { name: 'Book 2', author: 'Author B' });
    createLocalItem(col.id, { name: 'Book 3', author: 'Author C' });

    updateLocalItemStatus(col.id, b1.id, { statusLabelId: reading.id });
    updateLocalItemStatus(col.id, b2.id, { statusLabelId: finished.id, completedAt: '2026-12-10' });

    const filtered = queryLocalItems(col.id, new URLSearchParams(`statusLabelId=${finished.id}`));
    assert.equal(filtered.total, 1);
    assert.equal(filtered.totalUnfiltered, 3);
    assert.ok(filtered.statusOverview);
    assert.equal(filtered.statusOverview.backlogLabelId, notRead.id);
    assert.equal(filtered.statusOverview.inProgressLabelId, reading.id);
    assert.equal(filtered.statusOverview.completedLabelId, finished.id);
    assert.equal(filtered.statusOverview.members.length, 1);

    const member = filtered.statusOverview.members[0];
    assert.equal(member.userId, LOCAL_GUEST_USER_ID);
    assert.equal(member.totalItems, 3);
    assert.equal(member.countsByLabelId[notRead.id], 1);
    assert.equal(member.countsByLabelId[reading.id], 1);
    assert.equal(member.countsByLabelId[finished.id], 1);
    assert.deepEqual(
      member.inProgressItems.map((it) => it.id),
      [b1.id]
    );

    const untracked = createLocalCollection({
      name: 'Untracked Stuff',
      statusTrackingEnabled: false,
      fields: [{ fieldKey: 'name', label: 'Name', fieldType: 'text', isRequired: true }],
    });
    const untrackedItems = queryLocalItems(untracked.id, new URLSearchParams());
    assert.equal('statusOverview' in untrackedItems, false);
  });

  it('persists navigation tab preferences via PUT /api/preferences/tabs and rejects unknown collection IDs with 403', async () => {
    const col1 = createLocalCollection({
      name: 'Books',
      fields: [{ fieldKey: 'name', label: 'Title', fieldType: 'text', isRequired: true }],
    });
    const col2 = createLocalCollection({
      name: 'Vinyls',
      fields: [{ fieldKey: 'name', label: 'Album', fieldType: 'text', isRequired: true }],
    });

    // Defaults before saving preferences
    const initial = listLocalCollectionSummaries();
    assert.equal(initial[0].showInTabs, true);
    assert.equal(initial[0].tabSortOrder, null);
    assert.equal(initial[1].showInTabs, true);
    assert.equal(initial[1].tabSortOrder, null);

    // Save custom order and visibility via REST interceptor
    const saved = await handleLocalGuestRequest<{ tabs: Array<{ collectionId: string; showInTabs: boolean; sortOrder: number }> }>(
      '/api/preferences/tabs',
      {
        method: 'PUT',
        body: {
          tabs: [
            { collectionId: col1.id, showInTabs: false, sortOrder: 1 },
            { collectionId: col2.id, showInTabs: true, sortOrder: 0 },
          ],
        },
      }
    );
    assert.deepEqual(saved.tabs, [
      { collectionId: col2.id, showInTabs: true, sortOrder: 0 },
      { collectionId: col1.id, showInTabs: false, sortOrder: 1 },
    ]);

    const afterSave = listLocalCollectionSummaries();
    const s1 = afterSave.find((c) => c.id === col1.id)!;
    const s2 = afterSave.find((c) => c.id === col2.id)!;
    assert.equal(s1.showInTabs, false);
    assert.equal(s1.tabSortOrder, 1);
    assert.equal(s2.showInTabs, true);
    assert.equal(s2.tabSortOrder, 0);

    // Reject unknown collection IDs with 403
    await assert.rejects(
      () =>
        handleLocalGuestRequest('/api/preferences/tabs', {
          method: 'PUT',
          body: {
            tabs: [
              { collectionId: '00000000-0000-4000-8000-000000000099', showInTabs: true, sortOrder: 0 },
            ],
          },
        }),
      (err: unknown) => err instanceof LocalGuestError && err.status === 403
    );

    // Reject invalid payloads with 400
    await assert.rejects(
      () =>
        handleLocalGuestRequest('/api/preferences/tabs', {
          method: 'PUT',
          body: { tabs: 'not-an-array' },
        }),
      (err: unknown) => err instanceof LocalGuestError && err.status === 400
    );

    await assert.rejects(
      () =>
        handleLocalGuestRequest('/api/preferences/tabs', {
          method: 'PUT',
          body: {
            tabs: [
              { collectionId: col1.id, showInTabs: true, sortOrder: -1 },
            ],
          },
        }),
      (err: unknown) => err instanceof LocalGuestError && err.status === 400
    );

    await assert.rejects(
      () =>
        handleLocalGuestRequest('/api/preferences/tabs', {
          method: 'PUT',
          body: {
            tabs: [
              { collectionId: col1.id, showInTabs: true, sortOrder: 0 },
              { collectionId: col1.id, showInTabs: false, sortOrder: 1 },
            ],
          },
        }),
      (err: unknown) => err instanceof LocalGuestError && err.status === 400
    );

    // Deleting a collection cleans up its tab preferences cleanly
    deleteLocalCollection(col1.id);
    const remaining = listLocalCollectionSummaries();
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].id, col2.id);
    assert.equal(remaining[0].tabSortOrder, 0);
  });

  it('populates facets for genre and language in queryLocalItems even when isFilterable is false', () => {
    const col = createLocalCollection({
      name: 'Non-Filterable Genre & Language Books',
      fields: [
        {
          fieldKey: 'name',
          catalogKey: 'name',
          label: 'Title',
          fieldType: 'text',
          isRequired: true,
          isFilterable: false,
        },
        {
          fieldKey: 'author',
          catalogKey: 'author',
          label: 'Author',
          fieldType: 'text',
          isRequired: false,
          isFilterable: false,
        },
        {
          fieldKey: 'genre',
          catalogKey: 'genre',
          label: 'Genre',
          fieldType: 'text',
          isRequired: false,
          isFilterable: false,
        },
        {
          fieldKey: 'language',
          catalogKey: 'language',
          label: 'Language',
          fieldType: 'text',
          isRequired: false,
          isFilterable: false,
        },
      ],
    });

    createLocalItem(col.id, {
      name: 'Dune',
      author: 'Frank Herbert',
      genre: 'Sci-Fi',
      language: 'English',
    });
    createLocalItem(col.id, {
      name: 'Метро 2033',
      author: 'Дмитрий Глуховский',
      genre: 'Фантастика',
      language: 'Русский',
    });
    createLocalItem(col.id, {
      name: 'Neuromancer',
      author: 'William Gibson',
      genre: 'Sci-Fi',
      language: 'English',
    });

    // Unfiltered query includes genre & language facets (script-sorted) but omits non-filterable author
    const allRes = queryLocalItems(col.id, new URLSearchParams());
    assert.deepEqual(allRes.facets.genre, ['Фантастика', 'Sci-Fi']);
    assert.deepEqual(allRes.facets.language, ['Русский', 'English']);
    assert.equal('author' in allRes.facets, false);

    // Filtered query still returns unfiltered genre & language facets for modal suggestions
    const filteredRes = queryLocalItems(col.id, new URLSearchParams('q=Dune'));
    assert.equal(filteredRes.total, 1);
    assert.deepEqual(filteredRes.facets.genre, ['Фантастика', 'Sci-Fi']);
    assert.deepEqual(filteredRes.facets.language, ['Русский', 'English']);
  });
});


