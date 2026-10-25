import React, { useState, useEffect } from 'react';
import { AuthUser } from '../types';
import {
  X,
  Shield,
  KeyRound,
  Trash2,
  Check,
  AlertCircle,
  LogOut,
  Users,
  Lock,
  Loader2,
} from 'lucide-react';

interface AccessControlModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: AuthUser;
  authToken: string;
  onLogout: () => void;
  onUserListChanged?: () => void;
  totalBooks?: number;
  initialTab?: 'users' | 'change-pin' | 'guest-pin';
}

interface AllowedUserData {
  id: string;
  name: string;
  role: 'admin' | 'member';
  createdAt: string;
}

export const AccessControlModal: React.FC<AccessControlModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  authToken,
  onLogout,
  onUserListChanged,
  totalBooks,
  initialTab = 'users',
}) => {
  const [activeTab, setActiveTab] = useState<'users' | 'change-pin' | 'guest-pin'>(initialTab);
  const [users, setUsers] = useState<AllowedUserData[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<{ text: string; isError?: boolean } | null>(null);

  // Form states for changing PIN
  const [targetUserToChange, setTargetUserToChange] = useState<string>(currentUser.id);
  const [oldPin, setOldPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');

  // Form states for Guest PIN
  const [guestPinInput, setGuestPinInput] = useState('');
  const [guestPinInfo, setGuestPinInfo] = useState<{ configured: boolean; defaultPinIsActive: boolean } | null>(null);
  const [isSavingGuestPin, setIsSavingGuestPin] = useState(false);

  const fetchAllowedUsers = async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/auth/allowed-users', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setUsers(data.users || []);
      }
    } catch {
      // ignore
    } finally {
      setIsLoading(false);
    }
  };

  const fetchGuestPinInfo = async () => {
    try {
      const res = await fetch('/api/settings/guest-pin', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setGuestPinInfo(data);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (isOpen) {
      if (initialTab) {
        setActiveTab(initialTab);
      }
      fetchAllowedUsers();
      fetchGuestPinInfo();
    }
  }, [isOpen, initialTab, authToken]);

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPin !== confirmPin) {
      setStatusFeedback({ text: 'New PINs do not match.', isError: true });
      return;
    }
    if (newPin.length < 4) {
      setStatusFeedback({ text: 'PIN must be at least 4 digits.', isError: true });
      return;
    }

    try {
      const res = await fetch('/api/auth/update-pin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          targetUserId: targetUserToChange,
          oldPin,
          newPin,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update PIN');
      }

      setStatusFeedback({ text: 'PIN updated successfully!' });
      setOldPin('');
      setNewPin('');
      setConfirmPin('');
      setTimeout(() => setStatusFeedback(null), 3000);
    } catch (err: any) {
      setStatusFeedback({ text: err.message, isError: true });
    }
  };

  const handleRemoveUser = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to revoke access for ${name}?`)) return;

    try {
      const res = await fetch(`/api/auth/remove-user/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        setStatusFeedback({ text: `Revoked access for ${name}` });
        fetchAllowedUsers();
        if (onUserListChanged) onUserListChanged();
      }
    } catch (err: any) {
      setStatusFeedback({ text: err.message, isError: true });
    }
  };

  const handleUpdateGuestPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guestPinInput.trim() || guestPinInput.trim().length < 4) {
      setStatusFeedback({ text: 'Guest PIN must be at least 4 digits.', isError: true });
      return;
    }
    setIsSavingGuestPin(true);
    try {
      const res = await fetch('/api/settings/guest-pin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ newPin: guestPinInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update Guest PIN');
      }
      setStatusFeedback({ text: 'Guest PIN updated successfully!' });
      setGuestPinInput('');
      fetchGuestPinInfo();
      setTimeout(() => setStatusFeedback(null), 3500);
    } catch (err: any) {
      setStatusFeedback({ text: err.message || 'Failed to update PIN', isError: true });
    } finally {
      setIsSavingGuestPin(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      id="access-modal-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/70 backdrop-blur-xs overflow-y-auto"
      onClick={onClose}
    >
      <div
        id="access-modal-card"
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-lg bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-3xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-stone-100 dark:border-stone-800 bg-stone-50/80 dark:bg-stone-900/90">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-400 flex items-center justify-center">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-editorial text-lg font-bold text-stone-900 dark:text-stone-100 leading-none">
                Library Settings & Security
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                Manage access, PIN security, and library members
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded-lg hover:bg-stone-200/60 dark:hover:bg-stone-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Feedback Alert */}
        {statusFeedback && (
          <div
            className={`mx-6 mt-4 p-3 rounded-xl text-xs flex items-center gap-2 ${
              statusFeedback.isError
                ? 'bg-rose-50 text-rose-800 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900'
                : 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900'
            }`}
          >
            {statusFeedback.isError ? (
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
            ) : (
              <Check className="w-4 h-4 shrink-0 text-emerald-500" />
            )}
            <span>{statusFeedback.text}</span>
          </div>
        )}

        {/* Tabs */}
        <div className="px-6 pt-4 border-b border-stone-100 dark:border-stone-800 flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            id="tab-settings-users"
            onClick={() => setActiveTab('users')}
            className={`px-3 py-2 text-xs font-semibold rounded-t-lg transition-colors flex items-center gap-1.5 border-b-2 whitespace-nowrap cursor-pointer ${
              activeTab === 'users'
                ? 'border-amber-700 text-amber-800 dark:text-amber-400 font-bold'
                : 'border-transparent text-stone-500 hover:text-stone-800 dark:hover:text-stone-200'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Allowed People ({users.length})</span>
          </button>

          <button
            type="button"
            id="tab-settings-pin"
            onClick={() => setActiveTab('change-pin')}
            className={`px-3 py-2 text-xs font-semibold rounded-t-lg transition-colors flex items-center gap-1.5 border-b-2 whitespace-nowrap cursor-pointer ${
              activeTab === 'change-pin'
                ? 'border-amber-700 text-amber-800 dark:text-amber-400 font-bold'
                : 'border-transparent text-stone-500 hover:text-stone-800 dark:hover:text-stone-200'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Change PIN</span>
          </button>

          <button
            type="button"
            id="tab-settings-guest-pin"
            onClick={() => setActiveTab('guest-pin')}
            className={`px-3 py-2 text-xs font-semibold rounded-t-lg transition-colors flex items-center gap-1.5 border-b-2 whitespace-nowrap cursor-pointer ${
              activeTab === 'guest-pin'
                ? 'border-amber-700 text-amber-800 dark:text-amber-400 font-bold'
                : 'border-transparent text-stone-500 hover:text-stone-800 dark:hover:text-stone-200'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Guest PIN</span>
          </button>
        </div>

        {/* Tab Contents */}
        <div className="p-6">
          {/* TAB 1: Allowed People List */}
          {activeTab === 'users' && (
            <div className="space-y-4">
              <div className="space-y-2.5">
                {users.map((user) => {
                  const isPrimaryOwner = user.id === 'dima' || user.id === 'masha';
                  const isCurrent = user.id === currentUser.id;

                  return (
                    <div
                      key={user.id}
                      className="p-3.5 rounded-2xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200/80 dark:border-stone-700/60 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-white text-sm shadow-xs ${
                            user.id === 'dima'
                              ? 'bg-amber-800'
                              : user.id === 'masha'
                              ? 'bg-rose-700'
                              : 'bg-stone-600'
                          }`}
                        >
                          {user.name.charAt(0)}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-editorial text-base font-bold text-stone-900 dark:text-stone-100">
                              {user.name}
                            </span>
                            {isCurrent && (
                              <span className="px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                                You
                              </span>
                            )}
                            <span className="px-2 py-0.5 rounded-full bg-stone-200 dark:bg-stone-700 text-stone-700 dark:text-stone-300 text-[10px] font-semibold">
                              {isPrimaryOwner ? 'Co-Owner' : 'Member'}
                            </span>
                          </div>
                        </div>
                      </div>

                      {!isPrimaryOwner && (
                        <button
                          type="button"
                          onClick={() => handleRemoveUser(user.id, user.name)}
                          className="p-2 text-stone-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                          title="Revoke access"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 2: Change PIN */}
          {activeTab === 'change-pin' && (
            <form onSubmit={handleChangePin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                  Select User to update PIN:
                </label>
                <select
                  value={targetUserToChange}
                  onChange={(e) => setTargetUserToChange(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl"
                >
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.role})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                  New PIN:
                </label>
                <input
                  type="password"
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value)}
                  placeholder="Minimum 4 digits"
                  className="w-full px-3.5 py-2 text-sm bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl font-mono text-center tracking-widest"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                  Confirm New PIN:
                </label>
                <input
                  type="password"
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value)}
                  placeholder="Re-type new PIN"
                  className="w-full px-3.5 py-2 text-sm bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl font-mono text-center tracking-widest"
                />
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={!newPin || newPin !== confirmPin}
                  className="px-5 py-2.5 text-xs font-bold bg-amber-800 hover:bg-amber-900 text-white rounded-xl shadow-xs disabled:opacity-50"
                >
                  Save New PIN
                </button>
              </div>
            </form>
          )}

          {/* TAB 3: Guest PIN Management */}
          {activeTab === 'guest-pin' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-800/50 space-y-2">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                  <h3 className="font-editorial text-sm font-bold text-stone-900 dark:text-stone-100">
                    Guest Mode Access Control
                  </h3>
                </div>
                <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                  Guests use this 4-digit PIN to access the library in a restricted, read-only mode without seeing private reading progress or vinyl purchase prices.
                </p>
                <div className="mt-2 text-xs font-medium text-stone-700 dark:text-stone-300">
                  Status:{' '}
                  {guestPinInfo?.defaultPinIsActive ? (
                    <span className="font-bold text-amber-700 dark:text-amber-400">Default PIN (1111) is active</span>
                  ) : (
                    <span className="font-bold text-emerald-700 dark:text-emerald-400">Custom PIN configured</span>
                  )}
                </div>
              </div>

              <form onSubmit={handleUpdateGuestPin} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Set New Guest PIN:
                  </label>
                  <input
                    type="password"
                    maxLength={10}
                    value={guestPinInput}
                    onChange={(e) => setGuestPinInput(e.target.value)}
                    placeholder="Enter new 4+ digit PIN"
                    className="w-full px-3.5 py-2.5 text-base bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl font-mono text-center tracking-widest outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setGuestPinInput('1111');
                    }}
                    className="text-xs text-stone-500 hover:text-stone-800 dark:hover:text-stone-300 underline cursor-pointer"
                  >
                    Reset to default (1111)
                  </button>

                  <button
                    type="submit"
                    disabled={isSavingGuestPin || guestPinInput.trim().length < 4}
                    className="px-5 py-2 text-xs font-bold bg-amber-800 hover:bg-amber-900 text-white rounded-xl shadow-xs disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                  >
                    {isSavingGuestPin && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Save Guest PIN</span>
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>

        {/* Footer with Lock App / Logout */}
        <div className="px-6 py-4 border-t border-stone-100 dark:border-stone-800 bg-stone-50 dark:bg-stone-900/70 flex items-center justify-end">
          <button
            type="button"
            id="btn-lock-app-modal"
            onClick={() => {
              onClose();
              onLogout();
            }}
            className="flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/60 rounded-xl transition-colors cursor-pointer border border-rose-200 dark:border-rose-900/50"
          >
            <LogOut className="w-4 h-4" />
            <span>Lock Library</span>
          </button>
        </div>
      </div>
    </div>
  );
};
