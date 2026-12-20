import type { CollectionField, CollectionItem } from '../types';

function toFiniteNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'boolean') return null;
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
  return Number.isFinite(n) ? n : null;
}

export function getPrimaryPriceField(
  fields: readonly CollectionField[]
): CollectionField | null {
  return (
    fields.find((f) => f.fieldType === 'currency' && f.fieldKey === 'price') ||
    fields.find((f) => f.fieldType === 'currency' && f.catalogKey === 'price') ||
    fields.find((f) => f.fieldType === 'currency') ||
    null
  );
}

export function getItemNumericPrice(
  item: Pick<CollectionItem, 'data'>,
  priceField: Pick<CollectionField, 'fieldKey'> | null
): number | null {
  if (!priceField) return null;
  return toFiniteNumber(item.data[priceField.fieldKey]);
}

export interface PlayersFieldPair {
  minField: CollectionField | null;
  maxField: CollectionField | null;
}

export function getPlayersFields(fields: readonly CollectionField[]): PlayersFieldPair {
  const minField =
    fields.find((f) => f.fieldKey === 'min_players') ||
    fields.find((f) => f.catalogKey === 'min_players') ||
    null;
  const maxField =
    fields.find((f) => f.fieldKey === 'max_players') ||
    fields.find((f) => f.catalogKey === 'max_players') ||
    null;
  return { minField, maxField };
}

export function formatPlayersRange(minRaw: unknown, maxRaw: unknown): string | null {
  const minVal = toFiniteNumber(minRaw);
  const maxVal = toFiniteNumber(maxRaw);

  if (minVal !== null && maxVal !== null) {
    if (minVal === maxVal) {
      return `${minVal} ${minVal === 1 ? 'Player' : 'Players'}`;
    }
    const low = Math.min(minVal, maxVal);
    const high = Math.max(minVal, maxVal);
    return `${low}–${high} Players`;
  }

  if (minVal !== null) {
    return `${minVal}+ Players`;
  }

  if (maxVal !== null) {
    return `Up to ${maxVal} ${maxVal === 1 ? 'Player' : 'Players'}`;
  }

  return null;
}
