import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFieldsFromPreset,
  COLLECTION_PRESETS,
  DYNAMIC_SELECT_FIELD_KEYS,
  generateCustomFieldKey,
  isDynamicSelectField,
  sanitizeItemForGuest,
  STANDARD_FIELD_CATALOG,
  validateItemDataAgainstFields,
  type CollectionFieldDefinition,
} from '../../src/lib/fieldCatalog';

describe('fieldCatalog', () => {
  it('contains all 23 standard catalog fields and valid presets', () => {
    assert.equal(STANDARD_FIELD_CATALOG.length, 23);
    assert.ok(COLLECTION_PRESETS.length >= 5);

    for (const preset of COLLECTION_PRESETS) {
      const built = buildFieldsFromPreset(preset);
      assert.equal(built.length, preset.fieldKeys.length, `Preset ${preset.id} resolved all keys`);
    }
  });

  it('generates unique custom field keys from labels', () => {
    const existing = new Set(['name', 'custom_shelf_location']);
    const first = generateCustomFieldKey('Shelf Location!', existing);
    assert.equal(first, 'custom_shelf_location_2');

    const fallback = generateCustomFieldKey('   ', existing);
    assert.equal(fallback, 'custom_field');
  });

  it('validates required fields, types, options, URLs, and strips unknown keys', () => {
    const fields: CollectionFieldDefinition[] = [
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
        fieldKey: 'price',
        label: 'Price',
        fieldType: 'currency',
        options: [],
        isRequired: false,
        hiddenFromGuests: true,
        showOnCard: true,
        isFilterable: false,
        sortOrder: 1,
      },
      {
        fieldKey: 'condition',
        label: 'Condition',
        fieldType: 'select',
        options: ['Mint', 'Good', 'Fair'],
        isRequired: false,
        hiddenFromGuests: false,
        showOnCard: false,
        isFilterable: true,
        sortOrder: 2,
      },
      {
        fieldKey: 'created_date',
        label: 'Date',
        fieldType: 'date',
        options: [],
        isRequired: false,
        hiddenFromGuests: false,
        showOnCard: false,
        isFilterable: false,
        sortOrder: 3,
      },
      {
        fieldKey: 'signed',
        label: 'Signed',
        fieldType: 'boolean',
        options: [],
        isRequired: false,
        hiddenFromGuests: false,
        showOnCard: false,
        isFilterable: true,
        sortOrder: 4,
      },
      {
        fieldKey: 'link',
        label: 'Link',
        fieldType: 'url',
        options: [],
        isRequired: false,
        hiddenFromGuests: false,
        showOnCard: false,
        isFilterable: false,
        sortOrder: 5,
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
        sortOrder: 6,
      },
    ];

    // Valid payload with unknown key
    const ok = validateItemDataAgainstFields(
      {
        name: '  Dune  ',
        price: '24.995',
        condition: 'Mint',
        created_date: '1965-08-01',
        signed: 'true',
        link: 'https://example.com/dune',
        cover: '/uploads/11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222.webp',
        injected: 'should-be-dropped',
      },
      fields
    );
    assert.equal(ok.valid, true);
    assert.equal(ok.data.name, 'Dune');
    assert.equal(ok.data.price, 25);
    assert.equal(ok.data.condition, 'Mint');
    assert.equal(ok.data.created_date, '1965-08-01');
    assert.equal(ok.data.signed, true);
    assert.equal(ok.data.link, 'https://example.com/dune');
    assert.equal('injected' in ok.data, false);

    // Invalid payload checks
    const bad = validateItemDataAgainstFields(
      {
        name: '   ',
        price: 'not-a-number',
        condition: 'Broken',
        created_date: '01/08/1965',
        link: 'javascript:alert(1)',
        cover: 'http://127.0.0.1/secret.png',
      },
      fields
    );
    assert.equal(bad.valid, false);
    assert.ok(bad.errors.name);
    assert.ok(bad.errors.price);
    assert.ok(bad.errors.condition);
    assert.ok(bad.errors.created_date);
    assert.ok(bad.errors.link);
    assert.ok(bad.errors.cover);
  });

  it('sanitizeItemForGuest strips hiddenFromGuests fields and unknown keys', () => {
    const fields = [
      { fieldKey: 'name', hiddenFromGuests: false },
      { fieldKey: 'author', hiddenFromGuests: false },
      { fieldKey: 'price', hiddenFromGuests: true },
      { fieldKey: 'notes', hiddenFromGuests: true },
    ];

    const sanitized = sanitizeItemForGuest(
      {
        name: 'The Left Hand of Darkness',
        author: 'Ursula K. Le Guin',
        price: 42.5,
        notes: 'Secret gift receipt in drawer',
        extra_unknown: 'hidden',
      },
      fields
    );

    assert.deepEqual(sanitized, {
      name: 'The Left Hand of Darkness',
      author: 'Ursula K. Le Guin',
    });
  });

  it('isDynamicSelectField identifies text genre and language fields and rejects non-text or other keys', () => {
    assert.deepEqual(Array.from(DYNAMIC_SELECT_FIELD_KEYS).sort(), ['genre', 'language']);

    // Standard text genre and language fields
    assert.equal(isDynamicSelectField({ fieldKey: 'genre', catalogKey: 'genre', fieldType: 'text' }), true);
    assert.equal(isDynamicSelectField({ fieldKey: 'language', catalogKey: 'language', fieldType: 'text' }), true);

    // Without catalogKey (null, undefined, empty string)
    assert.equal(isDynamicSelectField({ fieldKey: 'genre', catalogKey: null, fieldType: 'text' }), true);
    assert.equal(isDynamicSelectField({ fieldKey: 'language', fieldType: 'text' }), true);
    assert.equal(isDynamicSelectField({ fieldKey: 'genre', catalogKey: '   ', fieldType: 'text' }), true);

    // Custom fieldKey backed by genre/language catalogKey
    assert.equal(
      isDynamicSelectField({ fieldKey: 'custom_primary_genre', catalogKey: 'genre', fieldType: 'text' }),
      true
    );
    assert.equal(
      isDynamicSelectField({ fieldKey: 'custom_edition_lang', catalogKey: ' language ', fieldType: 'text' }),
      true
    );

    // Non-text field types are never dynamic-select
    assert.equal(isDynamicSelectField({ fieldKey: 'genre', catalogKey: 'genre', fieldType: 'select' }), false);
    assert.equal(isDynamicSelectField({ fieldKey: 'genre', catalogKey: 'genre', fieldType: 'textarea' }), false);
    assert.equal(isDynamicSelectField({ fieldKey: 'language', catalogKey: 'language', fieldType: 'number' }), false);
    assert.equal(isDynamicSelectField({ fieldKey: 'language', catalogKey: 'language', fieldType: 'boolean' }), false);

    // Other catalog or custom keys return false
    assert.equal(isDynamicSelectField({ fieldKey: 'author', catalogKey: 'author', fieldType: 'text' }), false);
    assert.equal(isDynamicSelectField({ fieldKey: 'name', catalogKey: 'name', fieldType: 'text' }), false);
    assert.equal(isDynamicSelectField({ fieldKey: 'group', catalogKey: 'group', fieldType: 'text' }), false);
    assert.equal(isDynamicSelectField({ fieldKey: 'genre', catalogKey: 'author', fieldType: 'text' }), false);
  });
});
