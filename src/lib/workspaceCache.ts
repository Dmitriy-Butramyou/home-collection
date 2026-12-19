import type { CollectionDetail, ItemsResponse } from '../types';

interface WorkspaceCacheEntry {
  collection?: CollectionDetail;
  defaultItemsData?: ItemsResponse;
}

const workspaceCache = new Map<string, WorkspaceCacheEntry>();

export function getCachedCollectionDetail(collectionId: string): CollectionDetail | null {
  return workspaceCache.get(collectionId)?.collection ?? null;
}

export function setCachedCollectionDetail(collectionId: string, detail: CollectionDetail): void {
  const existing = workspaceCache.get(collectionId) ?? {};
  workspaceCache.set(collectionId, {
    ...existing,
    collection: detail,
  });
}

export function getCachedDefaultItems(collectionId: string): ItemsResponse | null {
  return workspaceCache.get(collectionId)?.defaultItemsData ?? null;
}

export function setCachedDefaultItems(collectionId: string, data: ItemsResponse): void {
  const existing = workspaceCache.get(collectionId) ?? {};
  workspaceCache.set(collectionId, {
    ...existing,
    defaultItemsData: data,
  });
}

export function invalidateCachedDefaultItems(collectionId: string): void {
  const existing = workspaceCache.get(collectionId);
  if (!existing) return;
  if (existing.collection) {
    workspaceCache.set(collectionId, { collection: existing.collection });
  } else {
    workspaceCache.delete(collectionId);
  }
}

export function invalidateWorkspaceCache(collectionId?: string): void {
  if (collectionId) {
    workspaceCache.delete(collectionId);
    return;
  }
  workspaceCache.clear();
}
