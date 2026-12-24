import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getCreatableSelectState } from '../../src/lib/creatableSelect';

describe('creatableSelect', () => {
  it('trims, drops empty entries, and deduplicates options case-insensitively while preserving first-seen casing and order', () => {
    const state = getCreatableSelectState(
      ['  Fantasy  ', '', '   ', 'Sci-Fi', 'fantasy', 'SCI-FI', 'Non-Fiction', '  Fantasy'],
      ''
    );

    assert.deepEqual(state.normalizedOptions, ['Fantasy', 'Sci-Fi', 'Non-Fiction']);
    assert.deepEqual(state.filteredOptions, ['Fantasy', 'Sci-Fi', 'Non-Fiction']);
    assert.notEqual(state.filteredOptions, state.normalizedOptions);
    assert.equal(state.trimmedInput, '');
    assert.equal(state.exactMatch, null);
    assert.equal(state.canCreate, false);
  });

  it('returns all normalizedOptions with canCreate=false for whitespace-only input', () => {
    const state = getCreatableSelectState(['English', 'Русский'], '    ');

    assert.deepEqual(state.normalizedOptions, ['English', 'Русский']);
    assert.deepEqual(state.filteredOptions, ['English', 'Русский']);
    assert.equal(state.trimmedInput, '');
    assert.equal(state.exactMatch, null);
    assert.equal(state.canCreate, false);
  });

  it('filters options case-insensitively by substring including Cyrillic and accented Latin', () => {
    const options = ['Science Fiction', 'Historical Fiction', 'Фантастика', 'Научная фантастика', 'Épopée'];

    const latinMatch = getCreatableSelectState(options, 'FICT');
    assert.deepEqual(latinMatch.filteredOptions, ['Science Fiction', 'Historical Fiction']);
    assert.equal(latinMatch.exactMatch, null);
    assert.equal(latinMatch.canCreate, true);

    const cyrillicMatch = getCreatableSelectState(options, 'фантаст');
    assert.deepEqual(cyrillicMatch.filteredOptions, ['Фантастика', 'Научная фантастика']);
    assert.equal(cyrillicMatch.exactMatch, null);
    assert.equal(cyrillicMatch.canCreate, true);

    const accentedMatch = getCreatableSelectState(options, 'épo');
    assert.deepEqual(accentedMatch.filteredOptions, ['Épopée']);
    assert.equal(accentedMatch.exactMatch, null);
    assert.equal(accentedMatch.canCreate, true);
  });

  it('detects case-insensitive exactMatch with surrounding whitespace and suppresses canCreate', () => {
    const state = getCreatableSelectState(['Fantasy', 'Sci-Fi', 'Русский'], '  sci-fi  ');

    assert.equal(state.trimmedInput, 'sci-fi');
    assert.equal(state.exactMatch, 'Sci-Fi');
    assert.equal(state.canCreate, false);
    assert.deepEqual(state.filteredOptions, ['Sci-Fi']);

    const cyrillicExact = getCreatableSelectState(['English', 'Русский'], '  русский ');
    assert.equal(cyrillicExact.exactMatch, 'Русский');
    assert.equal(cyrillicExact.canCreate, false);
  });

  it('sets canCreate=true and exactMatch=null for novel input and handles empty option lists', () => {
    const novel = getCreatableSelectState(['Fantasy', 'Mystery'], '  Cyberpunk  ');
    assert.equal(novel.trimmedInput, 'Cyberpunk');
    assert.equal(novel.exactMatch, null);
    assert.equal(novel.canCreate, true);
    assert.deepEqual(novel.filteredOptions, []);

    const emptyOptsEmptyInput = getCreatableSelectState([], '');
    assert.deepEqual(emptyOptsEmptyInput, {
      normalizedOptions: [],
      filteredOptions: [],
      trimmedInput: '',
      exactMatch: null,
      canCreate: false,
    });

    const emptyOptsWithInput = getCreatableSelectState([], '  Japanese  ');
    assert.deepEqual(emptyOptsWithInput, {
      normalizedOptions: [],
      filteredOptions: [],
      trimmedInput: 'Japanese',
      exactMatch: null,
      canCreate: true,
    });
  });
});
