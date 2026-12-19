import type {
  CollectionDetail,
  CollectionField,
  CollectionItem,
  CollectionStatusOverview,
  CollectionSummary,
  ItemsResponse,
  MemberStatusOverview,
  StatusLabel,
  TrackedMember,
} from '../types';

export interface ResolvedStatusRoles<T extends StatusLabel = StatusLabel> {
  backlogLabel: T | null;
  inProgressLabel: T | null;
  completedLabel: T | null;
}

const COMPLETED_REGEX = /\b(finish(?:ed)?|complet(?:ed|e)?|done|watched|played|spun)\b/i;
const BACKLOG_REGEX = /\b(not\s+\w+|to[-\s]\w+|unplayed|unread|unwatched|wishlist|backlog|queue|want\s+to)\b/i;
const IN_PROGRESS_REGEX = /\b(reading|watching|playing|listening|in\s+progress|currently|current|active|ongoing)\b/i;

const SECONDARY_SUBTITLE_PRIORITY_KEYS = [
  'author',
  'artist_or_band',
  'publisher',
  'genre',
  'group',
] as const;

function matchesCompletedLabel(label: string): boolean {
  return COMPLETED_REGEX.test(label) && !BACKLOG_REGEX.test(label);
}

export function resolveStatusRoles<T extends StatusLabel>(
  labels: readonly T[]
): ResolvedStatusRoles<T> {
  const sorted = labels
    .map((label, idx) => ({ label, idx }))
    .sort((a, b) => a.label.sortOrder - b.label.sortOrder || a.idx - b.idx)
    .map((entry) => entry.label);

  if (sorted.length === 0) {
    return {
      backlogLabel: null,
      inProgressLabel: null,
      completedLabel: null,
    };
  }

  // 1. Resolve completedLabel (must never accidentally match backlog labels like "Not Read")
  let completedLabel: T | null = null;
  const completionDateLabels = sorted.filter((l) => l.tracksCompletionDate === true);
  if (completionDateLabels.length > 0) {
    completedLabel =
      completionDateLabels.find((l) => matchesCompletedLabel(l.label)) ??
      completionDateLabels[0];
  } else {
    const matchedCompleted =
      sorted.find((l) => !l.isDefault && matchesCompletedLabel(l.label)) ??
      sorted.find((l) => matchesCompletedLabel(l.label)) ??
      null;
    if (matchedCompleted) {
      completedLabel = matchedCompleted;
    } else if (sorted.length >= 2) {
      const nonDefaultLabels = sorted.filter((l) => !l.isDefault);
      completedLabel =
        nonDefaultLabels.length > 0
          ? nonDefaultLabels[nonDefaultLabels.length - 1]
          : sorted[sorted.length - 1];
    }
  }

  // 2. Resolve backlogLabel from remaining labels
  const remaining = sorted.filter((l) => l !== completedLabel);
  const backlogLabel =
    remaining.find((l) => l.isDefault === true) ??
    remaining.find((l) => BACKLOG_REGEX.test(l.label)) ??
    remaining[0] ??
    null;

  // 3. Resolve inProgressLabel from remaining labels
  const rest = sorted.filter((l) => l !== completedLabel && l !== backlogLabel);
  let inProgressLabel: T | null = null;
  if (rest.length > 0) {
    inProgressLabel =
      rest.find((l) => IN_PROGRESS_REGEX.test(l.label)) ??
      (sorted.length >= 3 ? rest[0] : null);
  }

  return {
    backlogLabel,
    inProgressLabel,
    completedLabel,
  };
}

export function buildStatusOverview(
  allItems: readonly CollectionItem[],
  trackedMembers: readonly TrackedMember[],
  statusLabels: readonly StatusLabel[],
  maxInProgressPerMember = 24
): CollectionStatusOverview {
  const roles = resolveStatusRoles(statusLabels);
  const inProgressLabelId = roles.inProgressLabel?.id ?? null;
  const completedLabelId = roles.completedLabel?.id ?? null;
  const backlogLabelId = roles.backlogLabel?.id ?? null;
  const defaultLabelId =
    statusLabels.find((l) => l.isDefault)?.id ?? statusLabels[0]?.id ?? null;

  const cap = Number.isFinite(maxInProgressPerMember)
    ? Math.max(0, Math.floor(maxInProgressPerMember))
    : 24;

  const members: MemberStatusOverview[] = trackedMembers.map((member) => {
    const countsByLabelId: Record<string, number> = {};
    for (const label of statusLabels) {
      if (label.id) {
        countsByLabelId[label.id] = 0;
      }
    }

    const inProgressCandidates: Array<{ item: CollectionItem; sortKey: string }> = [];

    for (const item of allItems) {
      const entry = item.memberStatuses.find((s) => s.userId === member.id);
      const effectiveLabelId = entry?.statusLabelId ?? defaultLabelId;

      if (effectiveLabelId) {
        countsByLabelId[effectiveLabelId] = (countsByLabelId[effectiveLabelId] ?? 0) + 1;
      }

      if (inProgressLabelId && effectiveLabelId === inProgressLabelId) {
        inProgressCandidates.push({
          item,
          sortKey: entry?.updatedAt || item.updatedAt || item.createdAt || '',
        });
      }
    }

    inProgressCandidates.sort(
      (a, b) =>
        b.sortKey.localeCompare(a.sortKey) ||
        b.item.updatedAt.localeCompare(a.item.updatedAt) ||
        a.item.id.localeCompare(b.item.id)
    );

    return {
      userId: member.id,
      username: member.username,
      displayName: member.displayName,
      totalItems: allItems.length,
      countsByLabelId,
      inProgressItems: inProgressCandidates.slice(0, cap).map((c) => c.item),
    };
  });

  return {
    inProgressLabelId,
    completedLabelId,
    backlogLabelId,
    members,
  };
}

export function sortCollectionsForTabs<
  T extends Pick<CollectionSummary, 'id' | 'tabSortOrder'>
>(collections: readonly T[]): T[] {
  return collections
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      const aHasOrder =
        typeof a.item.tabSortOrder === 'number' && Number.isFinite(a.item.tabSortOrder);
      const bHasOrder =
        typeof b.item.tabSortOrder === 'number' && Number.isFinite(b.item.tabSortOrder);
      if (aHasOrder && bHasOrder) {
        return (a.item.tabSortOrder as number) - (b.item.tabSortOrder as number) || a.idx - b.idx;
      }
      if (aHasOrder) return -1;
      if (bHasOrder) return 1;
      return a.idx - b.idx;
    })
    .map((entry) => entry.item);
}

export function getSecondarySubtitle(
  item: Pick<CollectionItem, 'data'>,
  fields: readonly CollectionField[],
  titleFieldKey?: string | null
): string | null {
  const readString = (key: string): string | null => {
    const val = item.data[key];
    if (val === null || val === undefined) return null;
    const trimmed = String(val).trim();
    return trimmed !== '' ? trimmed : null;
  };

  for (const key of SECONDARY_SUBTITLE_PRIORITY_KEYS) {
    const field = fields.find((f) => f.fieldKey === key);
    if (!field || field.fieldKey === titleFieldKey || field.fieldType === 'image') {
      continue;
    }
    const val = readString(field.fieldKey);
    if (val !== null) {
      return val;
    }
  }

  for (const field of fields) {
    if (field.fieldKey === titleFieldKey) continue;
    if (field.fieldType !== 'text' && field.fieldType !== 'select') continue;
    const val = readString(field.fieldKey);
    if (val !== null) {
      return val;
    }
  }

  return null;
}

export function reorderList<T>(
  items: readonly T[],
  fromIndex: number,
  toIndex: number
): T[] {
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export type StatusDashboardMode = 'ready' | 'loading' | 'hidden';

export interface WorkspaceStatusDisplayState {
  expectsStatusDashboard: boolean;
  statusDashboardMode: StatusDashboardMode;
  showStandardSummaryPills: boolean;
}

export function resolveWorkspaceStatusDisplayState(params: {
  collection: Pick<
    CollectionDetail,
    'id' | 'statusTrackingEnabled' | 'statusLabels' | 'trackedMembers'
  > | null;
  collectionId: string;
  itemsData: Pick<ItemsResponse, 'statusOverview'> | null;
  loadingItems: boolean;
}): WorkspaceStatusDisplayState {
  const { collection, collectionId, itemsData, loadingItems } = params;
  const expectsStatusDashboard = Boolean(
    collection &&
      collection.id === collectionId &&
      collection.statusTrackingEnabled &&
      collection.statusLabels.length > 0 &&
      collection.trackedMembers.length > 0
  );

  if (
    expectsStatusDashboard &&
    itemsData?.statusOverview &&
    itemsData.statusOverview.members.length > 0
  ) {
    return {
      expectsStatusDashboard: true,
      statusDashboardMode: 'ready',
      showStandardSummaryPills: false,
    };
  }

  if (expectsStatusDashboard && !itemsData && loadingItems) {
    return {
      expectsStatusDashboard: true,
      statusDashboardMode: 'loading',
      showStandardSummaryPills: false,
    };
  }

  return {
    expectsStatusDashboard,
    statusDashboardMode: 'hidden',
    showStandardSummaryPills: true,
  };
}


