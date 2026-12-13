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
});
