import { apiRequest } from './api';
import {
  clearLocalGuestData,
  readLocalGuestStore,
  removeMigratedLocalCollection,
} from './localGuestStore';
import type { AuthPrincipal, CollectionDetail, CollectionItem } from '../types';

export interface LocalGuestMigrationResult {
  migratedCollections: number;
  migratedItems: number;
  failedCollections: number;
}

/**
 * Migrates collections, fields, status labels, local data-URI cover photos, items,
 * and member status entries from browser localStorage into the authenticated user's
 * PostgreSQL account. Removes each collection from localStorage only after it succeeds.
 */
export async function migrateLocalGuestDataToAccount(
  principal: AuthPrincipal
): Promise<LocalGuestMigrationResult> {
  if (principal.type !== 'user') {
    return { migratedCollections: 0, migratedItems: 0, failedCollections: 0 };
  }

  const store = readLocalGuestStore();
  if (store.collections.length === 0) {
    clearLocalGuestData();
    return { migratedCollections: 0, migratedItems: 0, failedCollections: 0 };
  }

  let migratedCollections = 0;
  let migratedItems = 0;
  let failedCollections = 0;

  for (const localCol of store.collections) {
    try {
      const createdRes = await apiRequest<{ collection: CollectionDetail }>('/api/collections', {
        method: 'POST',
        bypassLocalGuest: true,
        body: {
          name: localCol.name,
          description: localCol.description,
          icon: localCol.icon,
          accentColor: localCol.accentColor,
          familyId: null,
          statusTrackingEnabled: localCol.statusTrackingEnabled,
          statusTrackerName: localCol.statusTrackerName,
          fields: localCol.fields.map((f, idx) => ({
            fieldKey: f.fieldKey,
            catalogKey: f.catalogKey ?? null,
            label: f.label,
            fieldType: f.fieldType,
            options: f.options,
            isRequired: f.isRequired,
            hiddenFromGuests: f.hiddenFromGuests,
            showOnCard: f.showOnCard,
            isFilterable: f.isFilterable,
            sortOrder: idx,
          })),
          statusLabels: localCol.statusLabels.map((l, idx) => ({
            label: l.label,
            color: l.color,
            isDefault: l.isDefault,
            tracksCompletionDate: l.tracksCompletionDate,
            sortOrder: idx,
          })),
        },
      });

      const serverCol = createdRes.collection;

      // Map old local status label IDs -> newly created server status label IDs
      const statusIdMap = new Map<string, string>();
      localCol.statusLabels.forEach((localLabel, idx) => {
        const matchedByIndex = serverCol.statusLabels[idx];
        const matchedByName = serverCol.statusLabels.find(
          (sl) => sl.label.toLowerCase() === localLabel.label.toLowerCase()
        );
        const targetId = matchedByIndex?.id || matchedByName?.id;
        if (targetId) {
          statusIdMap.set(localLabel.id, targetId);
        }
      });

      const imageFieldKeys = new Set(
        localCol.fields.filter((f) => f.fieldType === 'image').map((f) => f.fieldKey)
      );

      // Migrate items oldest-first so created_at ordering stays natural
      const localItems = [...(store.itemsByCollection[localCol.id] || [])].reverse();
      for (const localItem of localItems) {
        const nextData: Record<string, unknown> = { ...localItem.data };

        for (const key of imageFieldKeys) {
          const val = nextData[key];
          if (typeof val === 'string' && val.startsWith('data:image/')) {
            try {
              const uploadRes = await apiRequest<{ url: string }>(`/api/uploads/${serverCol.id}`, {
                method: 'POST',
                bypassLocalGuest: true,
                body: { dataUrl: val },
              });
              nextData[key] = uploadRes.url;
            } catch {
              // Drop un-uploadable image rather than aborting the whole item migration
              nextData[key] = null;
            }
          }
        }

        const itemRes = await apiRequest<{ item: CollectionItem }>(
          `/api/collections/${serverCol.id}/items`,
          {
            method: 'POST',
            bypassLocalGuest: true,
            body: { data: nextData },
          }
        );
        migratedItems += 1;

        if (serverCol.statusTrackingEnabled && localItem.status?.statusLabelId) {
          const mappedLabelId = statusIdMap.get(localItem.status.statusLabelId);
          if (mappedLabelId) {
            await apiRequest(
              `/api/collections/${serverCol.id}/items/${itemRes.item.id}/status`,
              {
                method: 'PATCH',
                bypassLocalGuest: true,
                body: {
                  userId: principal.id,
                  statusLabelId: mappedLabelId,
                  completedAt: localItem.status.completedAt,
                },
              }
            ).catch(() => {
              // Best effort on status migration
            });
          }
        }
      }

      removeMigratedLocalCollection(localCol.id);
      migratedCollections += 1;
    } catch (err) {
      console.error('[Migration] Failed to migrate local collection:', localCol.name, err);
      failedCollections += 1;
    }
  }

  return { migratedCollections, migratedItems, failedCollections };
}
