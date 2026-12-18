import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  compareFieldValuesWithDirection,
  compareTextWithScriptOrder,
  getDefaultSortForCollection,
  getScriptSortGroup,
  sortCollectionItems,
  type SortableFieldMeta,
} from '../../src/lib/sorting';

describe('sorting helpers', () => {
  describe('getScriptSortGroup', () => {
    it('classifies numbers, Cyrillic, Latin, other scripts, and symbols with leading punctuation stripped', () => {
      assert.equal(getScriptSortGroup('0'), 0);
      assert.equal(getScriptSortGroup('1984'), 0);
      assert.equal(getScriptSortGroup('  "1984"'), 0);
      assert.equal(getScriptSortGroup('2Pac'), 0);

      assert.equal(getScriptSortGroup('Адитя'), 1);
      assert.equal(getScriptSortGroup('Ёж'), 1);
      assert.equal(getScriptSortGroup('Іван'), 1);
      assert.equal(getScriptSortGroup('Їжак'), 1);
      assert.equal(getScriptSortGroup('Євген'), 1);
      assert.equal(getScriptSortGroup('Ўладзімір'), 1);
      assert.equal(getScriptSortGroup('  «Метро 2033»'), 1);

      assert.equal(getScriptSortGroup('Asi Wind'), 2);
      assert.equal(getScriptSortGroup('Émile Zola'), 2);
      assert.equal(getScriptSortGroup('"Dune"'), 2);

      assert.equal(getScriptSortGroup('日本語'), 3);
      assert.equal(getScriptSortGroup('Ελλάδα'), 3);

      assert.equal(getScriptSortGroup('---'), 4);
      assert.equal(getScriptSortGroup('   '), 4);
      assert.equal(getScriptSortGroup(''), 4);
      assert.equal(getScriptSortGroup('***'), 4);
    });
  });

  describe('compareTextWithScriptOrder', () => {
    it('orders Numbers -> Cyrillic -> Latin -> Other -> Symbols with numeric collation and leading quote stripping', () => {
      const scrambled = [
        '---',
        'Magdalena',
        '10',
        'Том',
        'Asi Wind',
        '1984',
        '«Метро 2033»',
        'Адитя',
        'Gergely Orosz',
        '2',
        'Дмитрий',
        'Ёж',
        'Ежик',
        'Іван',
        '日本語',
      ];

      const sorted = [...scrambled].sort(compareTextWithScriptOrder);

      // Verify strict script group ordering: 0 -> 1 -> 2 -> 3 -> 4
      const groups = sorted.map(getScriptSortGroup);
      for (let i = 1; i < groups.length; i++) {
        assert.ok(groups[i] >= groups[i - 1], `Expected group ${groups[i]} >= ${groups[i - 1]}`);
      }

      // Numbers sorted numerically
      assert.deepEqual(sorted.slice(0, 3), ['2', '10', '1984']);

      // Cyrillic block comes after numbers and before Latin
      const cyrillicSlice = sorted.slice(3, 10);
      assert.equal(cyrillicSlice[0], 'Адитя');
      assert.equal(cyrillicSlice[1], 'Дмитрий');
      assert.ok(cyrillicSlice.includes('Ёж'));
      assert.ok(cyrillicSlice.includes('Ежик'));
      assert.ok(cyrillicSlice.includes('Іван'));
      assert.ok(
        cyrillicSlice.indexOf('Адитя') < cyrillicSlice.indexOf('«Метро 2033»') &&
          cyrillicSlice.indexOf('«Метро 2033»') < cyrillicSlice.indexOf('Том'),
        'Leading guillemets stripped so «Метро 2033» sorts under М between А and Т'
      );

      // Latin block comes after Cyrillic
      assert.deepEqual(sorted.slice(10, 13), ['Asi Wind', 'Gergely Orosz', 'Magdalena']);

      // Other scripts then pure symbols
      assert.equal(sorted[13], '日本語');
      assert.equal(sorted[14], '---');
    });

    it('is case-insensitive and handles quoted vs unquoted ties deterministically', () => {
      assert.equal(compareTextWithScriptOrder('dune', 'DUNE'), 0);
      assert.equal(compareTextWithScriptOrder('дмитрий', 'Дмитрий'), 0);
      assert.ok(compareTextWithScriptOrder('2', '10') < 0);
      assert.ok(compareTextWithScriptOrder('Адитя', 'Asi Wind') < 0);
      assert.ok(compareTextWithScriptOrder('1984', 'Адитя') < 0);
    });
  });

  describe('getDefaultSortForCollection', () => {
    it('resolves Books to author asc', () => {
      const fields: SortableFieldMeta[] = [
        { fieldKey: 'name', catalogKey: 'name', label: 'Title', fieldType: 'text' },
        { fieldKey: 'author', catalogKey: 'author', label: 'Author', fieldType: 'text' },
        { fieldKey: 'cover', catalogKey: 'cover', label: 'Cover', fieldType: 'image' },
      ];
      assert.deepEqual(getDefaultSortForCollection(fields), {
        sortBy: 'author',
        sortDir: 'asc',
      });
    });

    it('resolves Vinyls to artist_or_band asc', () => {
      const fields: SortableFieldMeta[] = [
        { fieldKey: 'album_title', catalogKey: 'album_title', label: 'Album', fieldType: 'text' },
        { fieldKey: 'artist_or_band', catalogKey: 'artist_or_band', label: 'Artist or Band', fieldType: 'text' },
      ];
      assert.deepEqual(getDefaultSortForCollection(fields), {
        sortBy: 'artist_or_band',
        sortDir: 'asc',
      });
    });

    it('resolves custom Brand label field to asc', () => {
      const fields: SortableFieldMeta[] = [
        { fieldKey: 'name', catalogKey: 'name', label: 'Model', fieldType: 'text' },
        { fieldKey: 'custom_maker', catalogKey: null, label: 'Watch Brand', fieldType: 'text' },
      ];
      assert.deepEqual(getDefaultSortForCollection(fields), {
        sortBy: 'custom_maker',
        sortDir: 'asc',
      });
    });

    it('resolves Board Games to name asc, album_title asc, or first text field asc', () => {
      const boardGames: SortableFieldMeta[] = [
        { fieldKey: 'name', catalogKey: 'name', label: 'Game Name', fieldType: 'text' },
        { fieldKey: 'players', catalogKey: null, label: 'Players', fieldType: 'number' },
      ];
      assert.deepEqual(getDefaultSortForCollection(boardGames), {
        sortBy: 'name',
        sortDir: 'asc',
      });

      const albumOnly: SortableFieldMeta[] = [
        { fieldKey: 'notes', catalogKey: null, label: 'Notes', fieldType: 'textarea' },
        { fieldKey: 'album_title', catalogKey: 'album_title', label: 'Album Title', fieldType: 'text' },
      ];
      assert.deepEqual(getDefaultSortForCollection(albumOnly), {
        sortBy: 'album_title',
        sortDir: 'asc',
      });

      const customText: SortableFieldMeta[] = [
        { fieldKey: 'price', catalogKey: 'price', label: 'Price', fieldType: 'currency' },
        { fieldKey: 'custom_title', catalogKey: null, label: 'Label', fieldType: 'text' },
      ];
      assert.deepEqual(getDefaultSortForCollection(customText), {
        sortBy: 'custom_title',
        sortDir: 'asc',
      });
    });

    it('falls back to createdAt desc when only image/textarea/non-text fields exist', () => {
      const fields: SortableFieldMeta[] = [
        { fieldKey: 'cover', catalogKey: 'cover', label: 'Cover', fieldType: 'image' },
        { fieldKey: 'notes', catalogKey: 'notes', label: 'Notes', fieldType: 'textarea' },
        { fieldKey: 'price', catalogKey: 'price', label: 'Price', fieldType: 'currency' },
      ];
      assert.deepEqual(getDefaultSortForCollection(fields), {
        sortBy: 'createdAt',
        sortDir: 'desc',
      });
    });
  });

  describe('compareFieldValuesWithDirection', () => {
    it('always sorts empty values last in both asc and desc', () => {
      for (const empty of [null, undefined, '', '   ']) {
        assert.equal(compareFieldValuesWithDirection(empty, 'Alpha', 'text', 'asc'), 1);
        assert.equal(compareFieldValuesWithDirection(empty, 'Alpha', 'text', 'desc'), 1);
        assert.equal(compareFieldValuesWithDirection('Alpha', empty, 'text', 'asc'), -1);
        assert.equal(compareFieldValuesWithDirection('Alpha', empty, 'text', 'desc'), -1);
        assert.equal(compareFieldValuesWithDirection(empty, null, 'text', 'asc'), 0);
        assert.equal(compareFieldValuesWithDirection(empty, '', 'text', 'desc'), 0);
      }
    });

    it('sorts numbers, currencies, booleans, and script-aware strings accurately in asc and desc', () => {
      assert.ok(compareFieldValuesWithDirection(2, 10, 'number', 'asc') < 0);
      assert.ok(compareFieldValuesWithDirection(2, 10, 'number', 'desc') > 0);
      assert.ok(compareFieldValuesWithDirection(9.5, 12.75, 'currency', 'asc') < 0);
      assert.ok(compareFieldValuesWithDirection(false, true, 'boolean', 'asc') < 0);
      assert.ok(compareFieldValuesWithDirection(false, true, 'boolean', 'desc') > 0);
      assert.ok(compareFieldValuesWithDirection('Дмитрий', 'Asi Wind', 'text', 'asc') < 0);
      assert.ok(compareFieldValuesWithDirection('Дмитрий', 'Asi Wind', 'text', 'desc') > 0);
    });
  });

  describe('sortCollectionItems', () => {
    const fields: SortableFieldMeta[] = [
      { fieldKey: 'name', catalogKey: 'name', label: 'Title', fieldType: 'text' },
      { fieldKey: 'author', catalogKey: 'author', label: 'Author', fieldType: 'text' },
      { fieldKey: 'cover', catalogKey: 'cover', label: 'Cover', fieldType: 'image' },
    ];

    it('does not mutate input, applies secondary ascending title tie-breaker, and createdAt DESC final tie-breaker', () => {
      const items = [
        {
          id: 'id-1',
          data: { name: 'Zebra', author: 'Дмитрий' },
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'id-2',
          data: { name: 'Alpha', author: 'Дмитрий' },
          createdAt: '2026-01-02T00:00:00.000Z',
          updatedAt: '2026-01-02T00:00:00.000Z',
        },
        {
          id: 'id-3',
          data: { name: 'Alpha', author: 'Дмитрий' },
          createdAt: '2026-01-05T00:00:00.000Z',
          updatedAt: '2026-01-05T00:00:00.000Z',
        },
        {
          id: 'id-4',
          data: { name: 'No Author' },
          createdAt: '2026-01-06T00:00:00.000Z',
          updatedAt: '2026-01-06T00:00:00.000Z',
        },
        {
          id: 'id-5',
          data: { name: 'English Book', author: 'Asi Wind' },
          createdAt: '2026-01-03T00:00:00.000Z',
          updatedAt: '2026-01-03T00:00:00.000Z',
        },
        {
          id: 'id-6',
          data: { name: 'Numeric Author', author: '1984 Collective' },
          createdAt: '2026-01-04T00:00:00.000Z',
          updatedAt: '2026-01-04T00:00:00.000Z',
        },
      ];
      const snapshot = items.map((i) => i.id);

      const sortedAsc = sortCollectionItems(items, fields, 'author', 'asc');
      assert.deepEqual(
        sortedAsc.map((i) => i.id),
        ['id-6', 'id-3', 'id-2', 'id-1', 'id-5', 'id-4']
      );
      assert.deepEqual(
        items.map((i) => i.id),
        snapshot
      );

      // In DESC, empty author ('id-4') stays last; shared author 'Дмитрий' still sorts secondary title ASC
      const sortedDesc = sortCollectionItems(items, fields, 'author', 'desc');
      assert.deepEqual(
        sortedDesc.map((i) => i.id),
        ['id-5', 'id-3', 'id-2', 'id-1', 'id-6', 'id-4']
      );
    });

    it('falls back safely to createdAt when sortBy is unknown, hidden, or an image field', () => {
      const visibleOnlyTitle: SortableFieldMeta[] = [
        { fieldKey: 'name', catalogKey: 'name', label: 'Title', fieldType: 'text' },
        { fieldKey: 'cover', catalogKey: 'cover', label: 'Cover', fieldType: 'image' },
      ];
      const items = [
        {
          id: 'older',
          data: { name: 'Beta', author: 'AAA' },
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'newer',
          data: { name: 'Alpha', author: 'ZZZ' },
          createdAt: '2026-01-05T00:00:00.000Z',
          updatedAt: '2026-01-05T00:00:00.000Z',
        },
      ];

      // 'author' is NOT in visibleOnlyTitle -> falls back to createdAt with requested direction
      const byHiddenDesc = sortCollectionItems(items, visibleOnlyTitle, 'author', 'desc');
      assert.deepEqual(
        byHiddenDesc.map((i) => i.id),
        ['newer', 'older']
      );

      const byImageAsc = sortCollectionItems(items, visibleOnlyTitle, 'cover', 'asc');
      assert.deepEqual(
        byImageAsc.map((i) => i.id),
        ['older', 'newer']
      );
    });
  });
});
