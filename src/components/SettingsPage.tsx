import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  KeyRound,
  Layers,
  Loader2,
  LogOut,
  Mail,
  PanelTop,
  Save,
  Shield,
  Sparkles,
  Trash2,
  User,
  UserCheck,
  UserCog,
  Users,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import type {
  AuthPrincipal,
  BasicFamily,
  CollectionDetail,
  CollectionSummary,
  TabPreferenceInput,
} from '../types';
import { AdminUsersModal } from './AdminUsersModal';
import { CollectionsManagementPanel } from './CollectionsManagementPanel';
import { FamilyModal } from './FamilyModal';
import { GuestAccessModal } from './GuestAccessModal';
import { TabPreferencesPanel } from './TabPreferencesPanel';

export type SettingsTab =
  | 'account'
  | 'collections'
  | 'tabs'
  | 'families'
  | 'guests'
  | 'admin';

export const SETTINGS_TAB_META: Record<SettingsTab, { title: string; subtitle: string }> = {
  account: {
    title: 'Account & Security',
    subtitle: 'Update your profile details, change your password, or permanently delete your account.',
  },
  collections: {
    title: 'Collections',
    subtitle:
      'Customize collection fields and status labels, export CSV backups, or create new collections.',
  },
  tabs: {
    title: 'Navigation Tabs',
    subtitle:
      'Choose which collections appear in your desktop top bar and mobile bottom bar, and drag or pick positions to reorder them.',
  },
  families: {
    title: 'Families & Invite Codes',
    subtitle: 'Every family member sees shared collections, can edit structure/items, and gets their own status tracker.',
  },
  guests: {
    title: 'Read-Only Guest Access',
    subtitle: 'Create named guest logins scoped to specific collections. Guests sign in on the Sign In screen with read-only access.',
  },
  admin: {
    title: 'User Approvals & Admin',
    subtitle: 'Approve new registrations, manage administrator access, reset passwords, or remove accounts.',
  },
};

interface SettingsPageProps {
  principal: AuthPrincipal;
  activeTab: SettingsTab;
  collections: CollectionSummary[];
  families: BasicFamily[];
  pendingUsersCount: number;
  onSelectTab: (tab: SettingsTab) => void;
  onBack: () => void;
  onPrincipalUpdated: (nextPrincipal: AuthPrincipal) => void;
  onFamiliesChanged: () => void;
  onCollectionsChanged?: () => Promise<void> | void;
  onTabPreferencesOptimisticChange?: (tabs: TabPreferenceInput[]) => void;
  onOpenCustomizeCollection?: (detail: CollectionDetail) => void;
  onCreateCollection?: () => void;
  onPendingCountChanged: (nextPendingCount: number) => void;
  onAccountDeleted: () => void;
  onLogout: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  principal,
  activeTab,
  collections,
  families,
  pendingUsersCount,
  onSelectTab,
  onBack,
  onPrincipalUpdated,
  onFamiliesChanged,
  onCollectionsChanged,
  onTabPreferencesOptimisticChange,
  onOpenCustomizeCollection,
  onCreateCollection,
  onPendingCountChanged,
  onAccountDeleted,
  onLogout,
  onNotify,
}) => {
  const effectiveTab: SettingsTab =
    activeTab === 'admin' && !principal.isAdmin ? 'account' : activeTab;

  // Profile form state
  const [displayName, setDisplayName] = useState(principal.displayName);
  const [username, setUsername] = useState(principal.username);
  const [email, setEmail] = useState(principal.email || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Password form state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Danger Zone delete account state
  const [showDeleteForm, setShowDeleteForm] = useState(false);
  const [deleteConfirmUsername, setDeleteConfirmUsername] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(principal.displayName);
    setUsername(principal.username);
    setEmail(principal.email || '');
  }, [principal.displayName, principal.username, principal.email]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setSavingProfile(true);
    try {
      const res = await apiRequest<{ principal: AuthPrincipal }>('/api/auth/profile', {
        method: 'PATCH',
        bypassLocalGuest: true,
        body: {
          displayName: displayName.trim(),
          username: username.trim().toLowerCase(),
          email: email.trim().toLowerCase(),
        },
      });
      onPrincipalUpdated(res.principal);
      onNotify('Profile updated.');
    } catch (err) {
      setProfileError(err instanceof ApiError ? err.message : 'Failed to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    if (newPassword.trim().length < 6) {
      setPasswordError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      await apiRequest('/api/auth/password', {
        method: 'POST',
        bypassLocalGuest: true,
        body: {
          currentPassword,
          newPassword,
        },
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onNotify('Password updated. Other active sessions were signed out.');
    } catch (err) {
      setPasswordError(err instanceof ApiError ? err.message : 'Failed to update password.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteError(null);
    if (deleteConfirmUsername.trim().toLowerCase() !== principal.username.toLowerCase()) {
      setDeleteError(`Please type "${principal.username}" to confirm deletion.`);
      return;
    }
    if (!deletePassword.trim()) {
      setDeleteError('Please enter your current password.');
      return;
    }
    setDeletingAccount(true);
    try {
      await apiRequest('/api/auth/account', {
        method: 'DELETE',
        bypassLocalGuest: true,
        body: { password: deletePassword },
      });
      onAccountDeleted();
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : 'Failed to delete account.');
      setDeletingAccount(false);
    }
  };

  const navItems: Array<{
    id: SettingsTab;
    label: string;
    icon: React.ReactNode;
    badge?: number;
    badgeTone?: 'amber' | 'stone';
  }> = [
    {
      id: 'account',
      label: 'Account & Security',
      icon: <UserCog className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'collections',
      label: 'Collections',
      icon: <Layers className="w-4 h-4 shrink-0 text-stone-700" />,
      badge: collections.length,
      badgeTone: 'stone',
    },
    {
      id: 'tabs',
      label: 'Navigation Tabs',
      icon: <PanelTop className="w-4 h-4 shrink-0 text-amber-700" />,
      badge: collections.filter((c) => c.showInTabs !== false).length,
      badgeTone: 'stone',
    },
    {
      id: 'families',
      label: 'Families & Invite Codes',
      icon: <Users className="w-4 h-4 shrink-0 text-amber-700" />,
      badge: families.length > 0 ? families.length : undefined,
      badgeTone: 'stone',
    },
    {
      id: 'guests',
      label: 'Read-Only Guest Access',
      icon: <Shield className="w-4 h-4 shrink-0 text-sky-700" />,
    },
    ...(principal.isAdmin
      ? [
          {
            id: 'admin' as const,
            label: 'User Approvals & Admin',
            icon: <UserCheck className="w-4 h-4 shrink-0 text-emerald-700" />,
            badge: pendingUsersCount > 0 ? pendingUsersCount : undefined,
            badgeTone: 'amber' as const,
          },
        ]
      : []),
  ];

  const meta = SETTINGS_TAB_META[effectiveTab];

  return (
    <div className="min-h-[calc(100vh-4rem)] flex flex-col md:flex-row">
      {/* Left Navigation Sidebar (Desktop) / Top Tab Bar (Mobile) */}
      <aside className="md:w-64 lg:w-72 bg-white border-b md:border-b-0 md:border-r border-stone-200/80 md:sticky md:top-16 md:h-[calc(100vh-4rem)] flex flex-col shrink-0">
        {/* User Identity Header */}
        <div className="px-5 py-4 sm:py-5 border-b border-stone-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-stone-900 text-white text-sm font-bold flex items-center justify-center uppercase shrink-0">
              {principal.displayName.slice(0, 1)}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-stone-900 truncate">
                {principal.displayName}
              </p>
              <p className="text-xs text-stone-500 truncate">@{principal.username}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onBack}
            className="md:hidden inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Home
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="p-3 flex md:flex-col gap-1.5 overflow-x-auto no-scrollbar md:flex-1">
          {navItems.map((item) => {
            const isActive = effectiveTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap md:whitespace-normal text-left transition-colors cursor-pointer shrink-0 md:w-full ${
                  isActive
                    ? 'bg-stone-900 text-white shadow-xs'
                    : 'text-stone-700 hover:bg-stone-100'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className={isActive ? 'text-amber-300 [&>svg]:text-amber-300' : ''}>
                    {item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                      item.badgeTone === 'amber'
                        ? 'bg-amber-500 text-white'
                        : isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-stone-200 text-stone-700'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Desktop Pinned Sign Out Footer */}
        <div className="hidden md:block p-3 border-t border-stone-200/70">
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Canvas */}
      <main className="flex-1 min-w-0 px-4 sm:px-8 lg:px-12 py-7 sm:py-10">
        <div className="max-w-3xl mx-auto space-y-6">
          {/* Page Section Heading */}
          <div>
            <h1 className="font-editorial text-3xl sm:text-4xl font-semibold text-stone-900 leading-tight">
              {meta.title}
            </h1>
            <p className="text-xs sm:text-sm text-stone-500 mt-1">{meta.subtitle}</p>
          </div>

          {effectiveTab === 'account' && (
            <div className="space-y-6">
              {/* Profile Details Card */}
              <form
                onSubmit={handleSaveProfile}
                className="p-5 sm:p-6 rounded-2xl bg-white border border-stone-200/80 shadow-2xs space-y-4"
              >
                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-stone-700">
                    Profile Details
                  </h2>
                  <p className="text-xs text-stone-500 mt-0.5">
                    Update your display name, login username, or email address.
                  </p>
                </div>

                {profileError && (
                  <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <span>{profileError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                      Display Name
                    </label>
                    <div className="relative">
                      <Sparkles className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        required
                        maxLength={64}
                        className="w-full pl-9 pr-3 py-2.5 bg-stone-50/70 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:bg-white transition-colors"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                      Username
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        required
                        minLength={2}
                        maxLength={32}
                        autoComplete="username"
                        className="w-full pl-9 pr-3 py-2.5 bg-stone-50/70 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:bg-white transition-colors"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      maxLength={254}
                      autoComplete="email"
                      className="w-full pl-9 pr-3 py-2.5 bg-stone-50/70 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:bg-white transition-colors"
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    {savingProfile ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    {savingProfile ? 'Saving...' : 'Save Profile'}
                  </button>
                </div>
              </form>

              {/* Change Password Card */}
              <form
                onSubmit={handleChangePassword}
                className="p-5 sm:p-6 rounded-2xl bg-white border border-stone-200/80 shadow-2xs space-y-4"
              >
                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-stone-700">
                    Change Password
                  </h2>
                  <p className="text-xs text-stone-500 mt-0.5">
                    Changing your password signs out all other devices while keeping this session active.
                  </p>
                </div>

                {passwordError && (
                  <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <span>{passwordError}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                    Current Password
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      required
                      autoComplete="current-password"
                      placeholder="Enter current password"
                      className="w-full pl-9 pr-3 py-2.5 bg-stone-50/70 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:bg-white transition-colors"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                      New Password
                    </label>
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                      minLength={6}
                      maxLength={128}
                      autoComplete="new-password"
                      placeholder="At least 6 characters"
                      className="w-full px-3.5 py-2.5 bg-stone-50/70 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:bg-white transition-colors"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                      Confirm New Password
                    </label>
                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      minLength={6}
                      maxLength={128}
                      autoComplete="new-password"
                      placeholder="Repeat new password"
                      className="w-full px-3.5 py-2.5 bg-stone-50/70 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:bg-white transition-colors"
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={savingPassword}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    {savingPassword ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <KeyRound className="w-3.5 h-3.5" />
                    )}
                    {savingPassword ? 'Updating...' : 'Update Password'}
                  </button>
                </div>
              </form>

              {/* Danger Zone Card */}
              <div className="p-5 sm:p-6 rounded-2xl bg-rose-50/50 border border-rose-200/90 space-y-4">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-xs font-bold uppercase tracking-wider text-rose-800">
                      Danger Zone
                    </h2>
                    <p className="text-xs text-rose-900/80 mt-1 leading-relaxed">
                      Permanently delete your account and all data you own—including all collections you created, their items, uploaded photos, read-only guest accounts, and sessions. This action cannot be undone.
                    </p>
                  </div>
                </div>

                {deleteError && (
                  <div className="flex items-start gap-2.5 p-3 rounded-xl bg-white border border-rose-300 text-rose-800 text-xs font-medium">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <span>{deleteError}</span>
                  </div>
                )}

                {!showDeleteForm ? (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setShowDeleteForm(true);
                        setDeleteError(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-rose-300 hover:bg-rose-600 hover:text-white hover:border-rose-600 text-rose-700 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete Account...
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={handleDeleteAccount}
                    className="p-4 rounded-xl bg-white border border-rose-200 space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-stone-700 mb-1">
                          Type <span className="font-mono text-rose-700">{principal.username}</span> to confirm
                        </label>
                        <input
                          type="text"
                          value={deleteConfirmUsername}
                          onChange={(e) => setDeleteConfirmUsername(e.target.value)}
                          placeholder={principal.username}
                          required
                          className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-stone-700 mb-1">
                          Current Password
                        </label>
                        <input
                          type="password"
                          value={deletePassword}
                          onChange={(e) => setDeletePassword(e.target.value)}
                          placeholder="Enter your password"
                          autoComplete="current-password"
                          required
                          className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:bg-white"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={deletingAccount}
                        onClick={() => {
                          setShowDeleteForm(false);
                          setDeleteConfirmUsername('');
                          setDeletePassword('');
                          setDeleteError(null);
                        }}
                        className="px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={deletingAccount}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        {deletingAccount ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                        {deletingAccount
                          ? 'Deleting Account...'
                          : 'Permanently Delete Account & All Data'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}

          {effectiveTab === 'collections' && (
            <div className="p-5 sm:p-6 rounded-2xl bg-white border border-stone-200/80 shadow-2xs">
              <CollectionsManagementPanel
                collections={collections}
                onOpenCustomize={(detail) => onOpenCustomizeCollection?.(detail)}
                onCreateCollection={() => onCreateCollection?.()}
                onNotify={onNotify}
              />
            </div>
          )}

          {effectiveTab === 'tabs' && (
            <div className="p-5 sm:p-6 rounded-2xl bg-white border border-stone-200/80 shadow-2xs">
              <TabPreferencesPanel
                collections={collections}
                onOptimisticChange={onTabPreferencesOptimisticChange}
                onSaved={onCollectionsChanged ?? onFamiliesChanged}
                onNotify={onNotify}
              />
            </div>
          )}

          {effectiveTab === 'families' && (
            <div className="p-5 sm:p-6 rounded-2xl bg-white border border-stone-200/80 shadow-2xs">
              <FamilyModal
                embedded
                onFamiliesChanged={onFamiliesChanged}
                onNotify={onNotify}
              />
            </div>
          )}

          {effectiveTab === 'guests' && (
            <div className="p-5 sm:p-6 rounded-2xl bg-white border border-stone-200/80 shadow-2xs">
              <GuestAccessModal
                embedded
                collections={collections}
                families={families}
                onNotify={onNotify}
              />
            </div>
          )}

          {effectiveTab === 'admin' && principal.isAdmin && (
            <div className="p-5 sm:p-6 rounded-2xl bg-white border border-stone-200/80 shadow-2xs">
              <AdminUsersModal
                embedded
                currentUserId={principal.id}
                onPendingCountChanged={onPendingCountChanged}
                onNotify={onNotify}
              />
            </div>
          )}

          {/* Mobile Sign Out Footer */}
          <div className="md:hidden pt-4 border-t border-stone-200/80 flex items-center justify-between gap-3">
            <span className="text-xs text-stone-500 truncate">{principal.email}</span>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold cursor-pointer shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </main>
    </div>
  );
};
