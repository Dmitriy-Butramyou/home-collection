import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatPlayersRange,
  getItemNumericPrice,
  getPlayersFields,
  getPrimaryPriceField,
} from '../../src/lib/cardFormatting';
import type { CollectionField } from '../../src/types';

function makeField(
  fieldKey: string,
  fieldType: CollectionField['fieldType'],
  overrides: Partial<CollectionField> = {}
): CollectionField {
  return {
    fieldKey,
    catalogKey: overrides.catalogKey ?? null,
    label: overrides.label ?? fieldKey,
    fieldType,
    options: [],
    isRequired: false,
    hiddenFromGuests: false,
    showOnCard: overrides.showOnCard ?? true,
    isFilterable: false,
    sortOrder: overrides.sortOrder ?? 0,
  };
}

describe('cardFormatting helpers', () => {
  describe('formatPlayersRange', () => {
    it('formats equal min and max players as a single count', () => {
      assert.equal(formatPlayersRange(2, 2), '2 Players');
      assert.equal(formatPlayersRange('2', '2'), '2 Players');
      assert.equal(formatPlayersRange(1, 1), '1 Player');
      assert.equal(formatPlayersRange(4, 4), '4 Players');
    });

    it('formats distinct min and max players as a range', () => {
      assert.equal(formatPlayersRange(2, 4), '2–4 Players');
      assert.equal(formatPlayersRange(4, 6), '4–6 Players');
      assert.equal(formatPlayersRange('1', '5'), '1–5 Players');
      // Normalizes inverted inputs cleanly
      assert.equal(formatPlayersRange(6, 4), '4–6 Players');
    });

    it('formats single-sided min or max values', () => {
      assert.equal(formatPlayersRange(2, null), '2+ Players');
      assert.equal(formatPlayersRange(1, ''), '1+ Players');
      assert.equal(formatPlayersRange(null, 4), 'Up to 4 Players');
      assert.equal(formatPlayersRange(undefined, 1), 'Up to 1 Player');
    });

    it('returns null when neither value is a valid number', () => {
      assert.equal(formatPlayersRange(null, null), null);
      assert.equal(formatPlayersRange('', undefined), null);
      assert.equal(formatPlayersRange('abc', false), null);
    });
  });

  describe('getPrimaryPriceField & getItemNumericPrice', () => {
    it('prefers fieldKey price, then catalogKey price, then first currency field', () => {
      const customCurrency = makeField('msrp', 'currency', { label: 'MSRP' });
      const catalogPrice = makeField('cost', 'currency', { catalogKey: 'price', label: 'Cost' });
      const exactPrice = makeField('price', 'currency', { label: 'Price' });

      assert.equal(getPrimaryPriceField([customCurrency, catalogPrice, exactPrice]), exactPrice);
      assert.equal(getPrimaryPriceField([customCurrency, catalogPrice]), catalogPrice);
      assert.equal(getPrimaryPriceField([customCurrency]), customCurrency);
      assert.equal(getPrimaryPriceField([makeField('name', 'text')]), null);
    });

    it('extracts finite numeric prices and ignores empty or invalid values', () => {
      const priceField = makeField('price', 'currency');
      assert.equal(getItemNumericPrice({ data: { price: 30.49 } }, priceField), 30.49);
      assert.equal(getItemNumericPrice({ data: { price: '45.00' } }, priceField), 45);
      assert.equal(getItemNumericPrice({ data: { price: 0 } }, priceField), 0);
      assert.equal(getItemNumericPrice({ data: { price: '' } }, priceField), null);
      assert.equal(getItemNumericPrice({ data: { price: null } }, priceField), null);
      assert.equal(getItemNumericPrice({ data: {} }, priceField), null);
      assert.equal(getItemNumericPrice({ data: { price: 10 } }, null), null);
    });
  });

  describe('getPlayersFields', () => {
    it('detects min_players and max_players by fieldKey or catalogKey', () => {
      const minF = makeField('min_players', 'number');
      const maxF = makeField('max_players', 'number');
      assert.deepEqual(getPlayersFields([minF, maxF]), { minField: minF, maxField: maxF });

      const renamedMin = makeField('players_from', 'number', { catalogKey: 'min_players' });
      const renamedMax = makeField('players_to', 'number', { catalogKey: 'max_players' });
      assert.deepEqual(getPlayersFields([renamedMin, renamedMax]), {
        minField: renamedMin,
        maxField: renamedMax,
      });
    });
  });
});
