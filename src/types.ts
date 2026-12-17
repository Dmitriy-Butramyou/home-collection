import type { FieldType, StatusColor } from './lib/fieldCatalog';

export type { FieldType, StatusColor };

export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface AuthPrincipal {
  type: 'user' | 'guest' | 'local_guest';
  id: string;
  email?: string;
  username: string;
  displayName: string;
  isAdmin?: boolean;
  familyId?: string | null;
}

export interface AdminUserRecord {
  id: string;
  email: string;
  username: string;
  displayName: string;
  isAdmin: boolean;
  approvalStatus: ApprovalStatus;
  approvedAt: string | null;
  createdAt: string;
}

export interface BasicFamily {
  id: string;
  name: string;
}

export interface FamilyMember {
  id: string;
  username: string;
  displayName: string;
  joinedAt: string;
}

export interface FamilyInvite {
  id: string;
  code: string;
  createdBy: string;
  expiresAt: string | null;
  createdAt: string;
}

export interface Family {
  id: string;
  name: string;
  createdBy: string;
  createdAt: string;
  members: FamilyMember[];
  invites: FamilyInvite[];
}

export interface CollectionField {
  id?: string;
  fieldKey: string;
  catalogKey?: string | null;
  label: string;
  fieldType: FieldType;
  options: string[];
  isRequired: boolean;
  hiddenFromGuests: boolean;
  showOnCard: boolean;
  isFilterable: boolean;
  sortOrder: number;
}

export interface StatusLabel {
  id?: string;
  label: string;
  color: StatusColor;
  isDefault: boolean;
  tracksCompletionDate: boolean;
  sortOrder: number;
}

export interface TrackedMember {
  id: string;
  username: string;
  displayName: string;
}

export interface CollectionSummary {
  id: string;
  name: string;
  description: string;
  icon: string;
  accentColor: string;
  ownerUserId: string;
  ownerDisplayName: string;
  familyId: string | null;
  familyName: string | null;
  statusTrackingEnabled: boolean;
  statusTrackerName: string;
  itemCount: number;
  fieldCount: number;
  canEdit: boolean;
  showInTabs?: boolean;
  tabSortOrder?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface TabPreferenceInput {
  collectionId: string;
  showInTabs: boolean;
  sortOrder: number;
}

export interface CollectionDetail {
  id: string;
  name: string;
  description: string;
  icon: string;
  accentColor: string;
  ownerUserId: string;
  ownerDisplayName: string;
  familyId: string | null;
  familyName: string | null;
  statusTrackingEnabled: boolean;
  statusTrackerName: string;
  itemCount: number;
  fields: CollectionField[];
  statusLabels: StatusLabel[];
  trackedMembers: TrackedMember[];
  canEdit: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MemberStatusEntry {
  userId: string;
  username: string;
  displayName: string;
  statusLabelId: string | null;
  statusLabel: string | null;
  statusColor: StatusColor;
  tracksCompletionDate: boolean;
  completedAt: string | null;
  updatedAt: string | null;
}

export interface CollectionItem {
  id: string;
  collectionId: string;
  data: Record<string, unknown>;
  localImages?: Record<string, string>;
  memberStatuses: MemberStatusEntry[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CurrencyFieldSummary {
  fieldKey: string;
  label: string;
  total: number;
  average: number;
  count: number;
}

export interface MemberStatusOverview {
  userId: string;
  username: string;
  displayName: string;
  totalItems: number;
  countsByLabelId: Record<string, number>;
  inProgressItems: CollectionItem[];
}

export interface CollectionStatusOverview {
  inProgressLabelId: string | null;
  completedLabelId: string | null;
  backlogLabelId: string | null;
  members: MemberStatusOverview[];
}

export interface ItemsResponse {
  items: CollectionItem[];
  total: number;
  totalUnfiltered: number;
  page: number;
  pageSize: number;
  facets: Record<string, string[]>;
  summary: {
    totalItems: number;
    currencyFields: CurrencyFieldSummary[];
  };
  statusOverview?: CollectionStatusOverview;
}

export interface GuestAccount {
  id: string;
  username: string;
  displayName: string;
  ownerUserId: string;
  familyId: string | null;
  familyName: string | null;
  isActive: boolean;
  collectionIds: string[];
  createdAt: string;
  updatedAt: string;
}
