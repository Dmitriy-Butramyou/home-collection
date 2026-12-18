import type { CollectionField, CollectionItem, FieldType } from '../types';

export interface DefaultSortConfig {
  sortBy: string;
  sortDir: 'asc' | 'desc';
}

export type SortableFieldMeta = Pick<
  CollectionField,
  'fieldKey' | 'catalogKey' | 'label' | 'fieldType'
>;

export function getScriptSortGroup(value: string): number {
  const stripped = value.trim().replace(/^[^\p{L}\p{N}]+/u, '');
  if (!stripped) return 4;
  if (/^\p{N}/u.test(stripped)) return 0;
  if (/^\p{Script=Cyrillic}/u.test(stripped)) return 1;
  if (/^\p{Script=Latin}/u.test(stripped)) return 2;
  return 3;
}

export function compareTextWithScriptOrder(a: string, b: string): number {
  const sa = a.trim();
  const sb = b.trim();
  const groupA = getScriptSortGroup(sa);
  const groupB = getScriptSortGroup(sb);

  if (groupA !== groupB) {
    return groupA - groupB;
  }

  if (groupA === 4) {
    return sa.localeCompare(sb, undefined, { numeric: true, sensitivity: 'base' });
  }

  const locale = groupA === 1 ? 'ru' : groupA === 2 ? 'en' : undefined;
  const keyA = sa.replace(/^[^\p{L}\p{N}]+/u, '');
  const keyB = sb.replace(/^[^\p{L}\p{N}]+/u, '');
  const primary = keyA.localeCompare(keyB, locale, { numeric: true, sensitivity: 'base' });
  if (primary !== 0) {
    return primary;
  }
  return sa.localeCompare(sb, locale, { numeric: true, sensitivity: 'base' });
}

export function getDefaultSortForCollection(
  fields: readonly SortableFieldMeta[]
): DefaultSortConfig {
  const sortable = fields.filter((f) => f.fieldType !== 'image' && f.fieldType !== 'textarea');

  const authorField = sortable.find(
    (f) => f.fieldKey === 'author' || f.catalogKey === 'author'
  );
  if (authorField) {
    return { sortBy: authorField.fieldKey, sortDir: 'asc' };
  }

  const artistOrBrandField = sortable.find(
    (f) =>
      f.fieldKey === 'artist_or_band' ||
      f.catalogKey === 'artist_or_band' ||
      /\b(artist|band|brand)\b/i.test(f.label)
  );
  if (artistOrBrandField) {
    return { sortBy: artistOrBrandField.fieldKey, sortDir: 'asc' };
  }

  const primaryTitleField =
    sortable.find((f) => f.fieldKey === 'name') ??
    sortable.find((f) => f.fieldKey === 'album_title') ??
    sortable.find((f) => f.fieldType === 'text');
  if (primaryTitleField) {
    return { sortBy: primaryTitleField.fieldKey, sortDir: 'asc' };
  }

  return { sortBy: 'createdAt', sortDir: 'desc' };
}

function isEmptyValue(v: unknown): boolean {
  return v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
}

export function compareFieldValuesWithDirection(
  aVal: unknown,
  bVal: unknown,
  fieldType: FieldType | string,
  sortDir: 'asc' | 'desc'
): number {
  const aEmpty = isEmptyValue(aVal);
  const bEmpty = isEmptyValue(bVal);
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;

  let cmp: number;
  if (fieldType === 'number' || fieldType === 'currency') {
    const na = Number(aVal);
    const nb = Number(bVal);
    if (Number.isFinite(na) && Number.isFinite(nb)) {
      cmp = na - nb;
    } else {
      cmp = compareTextWithScriptOrder(String(aVal), String(bVal));
    }
  } else if (fieldType === 'boolean') {
    cmp = Number(Boolean(aVal)) - Number(Boolean(bVal));
  } else {
    cmp = compareTextWithScriptOrder(String(aVal), String(bVal));
  }

  return sortDir === 'asc' ? cmp : -cmp;
}

export function sortCollectionItems<
  T extends Pick<CollectionItem, 'id' | 'data' | 'createdAt' | 'updatedAt'>
>(
  items: readonly T[],
  visibleFields: readonly SortableFieldMeta[],
  sortBy: string,
  sortDir: 'asc' | 'desc'
): T[] {
  const fieldByKey = new Map(visibleFields.map((f) => [f.fieldKey, f]));
  const nonImageFields = visibleFields.filter((f) => f.fieldType !== 'image');
  const primaryTitleField =
    nonImageFields.find((f) => f.fieldKey === 'name') ??
    nonImageFields.find((f) => f.fieldKey === 'album_title') ??
    nonImageFields.find((f) => f.fieldType === 'text') ??
    null;

  const dirMultiplier = sortDir === 'asc' ? 1 : -1;

  return [...items].sort((a, b) => {
    let cmp = 0;
    if (sortBy === 'createdAt') {
      cmp = a.createdAt.localeCompare(b.createdAt) * dirMultiplier;
    } else if (sortBy === 'updatedAt') {
      cmp = a.updatedAt.localeCompare(b.updatedAt) * dirMultiplier;
    } else {
      const field = fieldByKey.get(sortBy);
      if (field && field.fieldType !== 'image') {
        cmp = compareFieldValuesWithDirection(
          a.data[sortBy],
          b.data[sortBy],
          field.fieldType,
          sortDir
        );
      } else {
        cmp = a.createdAt.localeCompare(b.createdAt) * dirMultiplier;
      }
    }

    if (cmp !== 0) return cmp;

    if (primaryTitleField && sortBy !== primaryTitleField.fieldKey) {
      const secondary = compareFieldValuesWithDirection(
        a.data[primaryTitleField.fieldKey],
        b.data[primaryTitleField.fieldKey],
        primaryTitleField.fieldType,
        'asc'
      );
      if (secondary !== 0) return secondary;
    }

    const createdDesc = b.createdAt.localeCompare(a.createdAt);
    if (createdDesc !== 0) return createdDesc;
    return a.id.localeCompare(b.id);
  });
}
