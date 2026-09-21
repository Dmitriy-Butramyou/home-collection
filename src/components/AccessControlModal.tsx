import React, { useState, useEffect } from 'react';
import { AuthUser } from '../types';
import {
  X,
  Shield,
  UserPlus,
  KeyRound,
  Trash2,
  Check,
  AlertCircle,
  LogOut,
  Users,
  Lock,
  Cloud,
} from 'lucide-react';

interface AccessControlModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: AuthUser;
  authToken: string;
  onLogout: () => void;
  onUserListChanged?: () => void;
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
}) => {
  const [activeTab, setActiveTab] = useState<'users' | 'change-pin' | 'add-user'>('users');
  const [users, setUsers] = useState<AllowedUserData[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<{ text: string; isError?: boolean } | null>(null);

  // Form states for changing PIN
  const [targetUserToChange, setTargetUserToChange] = useState<string>(currentUser.id);
  const [oldPin, setOldPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');

  // Form states for adding user
  const [newUserName, setNewUserName] = useState('');
  const [newUserPin, setNewUserPin] = useState('');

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

  useEffect(() => {
    if (isOpen) {
      fetchAllowedUsers();
    }
  }, [isOpen, authToken]);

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

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserName.trim() || !newUserPin.trim()) {
      setStatusFeedback({ text: 'Name and initial PIN are required.', isError: true });
      return;
    }

    try {
      const res = await fetch('/api/auth/add-user', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          name: newUserName.trim(),
          pin: newUserPin.trim(),
          role: 'member',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to add user');
      }

      setStatusFeedback({ text: `Added ${data.user.name} to allowed access list!` });
      setNewUserName('');
      setNewUserPin('');
      fetchAllowedUsers();
      if (onUserListChanged) onUserListChanged();
      setActiveTab('users');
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
                Access & Privacy Settings
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                Manage who has permission to view & edit your library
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
        <div className="px-6 pt-4 border-b border-stone-100 dark:border-stone-800 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-t-lg transition-colors flex items-center gap-1.5 border-b-2 ${
              activeTab === 'users'
                ? 'border-amber-700 text-amber-800 dark:text-amber-400 font-bold'
                : 'border-transparent text-stone-500 hover:text-stone-800'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Allowed People ({users.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('change-pin')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-t-lg transition-colors flex items-center gap-1.5 border-b-2 ${
              activeTab === 'change-pin'
                ? 'border-amber-700 text-amber-800 dark:text-amber-400 font-bold'
                : 'border-transparent text-stone-500 hover:text-stone-800'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Change PIN</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('add-user')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-t-lg transition-colors flex items-center gap-1.5 border-b-2 ${
              activeTab === 'add-user'
                ? 'border-amber-700 text-amber-800 dark:text-amber-400 font-bold'
                : 'border-transparent text-stone-500 hover:text-stone-800'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Invite Person</span>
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

              <div className="pt-3 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between text-xs text-stone-500">
                <span>Total authorized readers: {users.length}</span>
                <button
                  type="button"
                  onClick={() => setActiveTab('add-user')}
                  className="font-semibold text-amber-800 dark:text-amber-400 hover:underline flex items-center gap-1"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Add another person</span>
                </button>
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

          {/* TAB 3: Invite Person */}
          {activeTab === 'add-user' && (
            <form onSubmit={handleAddUser} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                  Person&apos;s Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  placeholder="e.g. Alex"
                  className="w-full px-3.5 py-2 text-sm bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                  Assign Entry PIN <span className="text-rose-500">*</span>
                </label>
                <input
                  type="password"
                  value={newUserPin}
                  onChange={(e) => setNewUserPin(e.target.value)}
                  placeholder="e.g. 5555"
                  className="w-full px-3.5 py-2 text-sm bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl font-mono text-center tracking-widest"
                />
                <p className="text-[11px] text-stone-500 mt-1">
                  Share this PIN with them so they can enter the library.
                </p>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={!newUserName.trim() || !newUserPin.trim()}
                  className="px-5 py-2.5 text-xs font-bold bg-stone-900 dark:bg-amber-700 text-white rounded-xl shadow-xs disabled:opacity-50"
                >
                  Grant Access
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Footer with Lock App / Logout */}
        <div className="px-6 py-4 border-t border-stone-100 dark:border-stone-800 bg-stone-50 dark:bg-stone-900/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-1.5 text-xs text-stone-500">
              <Lock className="w-3.5 h-3.5 text-emerald-600" />
              <span>PINs encrypted with PBKDF2 & salt in database</span>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-400 font-medium">
              <Cloud className="w-3.5 h-3.5 text-amber-600" />
              <span>Synced with Firebase Firestore Cloud Database</span>
            </div>
          </div>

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
