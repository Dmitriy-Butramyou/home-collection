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
  Image as ImageIcon,
  RefreshCw,
  Sparkles,
  Download,
} from 'lucide-react';

interface AccessControlModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: AuthUser;
  authToken: string;
  onLogout: () => void;
  onUserListChanged?: () => void;
  totalBooks?: number;
  initialTab?: 'users' | 'change-pin' | 'guest-pin' | 'media';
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
  const [activeTab, setActiveTab] = useState<'users' | 'change-pin' | 'guest-pin' | 'media'>(initialTab);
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
  const [isRevokingSessions, setIsRevokingSessions] = useState(false);

  const isAdmin = currentUser.role === 'admin';

  // States for Media Proxy & Image Optimization
  const [mediaStatus, setMediaStatus] = useState<any>(null);
  const [isLoadingMedia, setIsLoadingMedia] = useState(false);
  const [isLocalizingAll, setIsLocalizingAll] = useState(false);
  const [isRetryingFailed, setIsRetryingFailed] = useState(false);
  const [isDownloadingArchive, setIsDownloadingArchive] = useState(false);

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
    if (!isAdmin) return;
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

  const handleRevokeOtherSessions = async () => {
    if (!confirm('Sign out all other devices and active sessions? Your current session will stay logged in.')) {
      return;
    }
    setIsRevokingSessions(true);
    try {
      const res = await fetch('/api/auth/revoke-all-sessions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to revoke sessions');
      }
      setStatusFeedback({ text: data.message || 'Revoked all other active sessions.' });
    } catch (err: any) {
      setStatusFeedback({ text: err.message || 'Failed to revoke sessions', isError: true });
    } finally {
      setIsRevokingSessions(false);
    }
  };

  const fetchMediaStatus = async () => {
    setIsLoadingMedia(true);
    try {
      const res = await fetch('/api/media/status', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setMediaStatus(data);
      }
    } catch {
      // ignore
    } finally {
      setIsLoadingMedia(false);
    }
  };

  const handleLocalizeAll = async () => {
    setIsLocalizingAll(true);
    try {
      const res = await fetch('/api/media/localize-all', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await res.json();
      if (res.ok) {
        setStatusFeedback({ text: data.message || 'Started localization pipeline for all items!' });
        fetchMediaStatus();
      } else {
        setStatusFeedback({ text: data.error || 'Failed to trigger localization', isError: true });
      }
    } catch (err: any) {
      setStatusFeedback({ text: err.message, isError: true });
    } finally {
      setIsLocalizingAll(false);
    }
  };

  const handleRetryFailed = async () => {
    setIsRetryingFailed(true);
    try {
      const res = await fetch('/api/media/retry-failed', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await res.json();
      if (res.ok) {
        setStatusFeedback({ text: data.message || 'Queued retry for failed items!' });
        fetchMediaStatus();
      } else {
        setStatusFeedback({ text: data.error || 'Failed to retry', isError: true });
      }
    } catch (err: any) {
      setStatusFeedback({ text: err.message, isError: true });
    } finally {
      setIsRetryingFailed(false);
    }
  };

  const handleDownloadArchive = async () => {
    setIsDownloadingArchive(true);
    setStatusFeedback(null);
    try {
      const res = await fetch('/api/media/download-archive', {
        method: 'GET',
        headers: { Authorization: `Bearer ${authToken}` },
      });

      if (!res.ok) {
        let errMessage = 'Failed to download image archive.';
        try {
          const errData = await res.json();
          if (errData?.error) errMessage = errData.error;
        } catch {}
        setStatusFeedback({ text: errMessage, isError: true });
        return;
      }

      const fileCountHeader = res.headers.get('X-Archive-File-Count');
      const disposition = res.headers.get('Content-Disposition') || '';
      const filenameMatch = disposition.match(/filename="([^"]+)"/i);
      const today = new Date().toISOString().split('T')[0];
      const downloadName = filenameMatch?.[1] || `home_collection_images_${today}.zip`;

      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = downloadName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);

      const countLabel = fileCountHeader ? `${fileCountHeader} images` : 'all available images';
      setStatusFeedback({
        text: `Archive downloaded with ${countLabel} (book/, game/, vinyl/).`,
      });
      fetchMediaStatus();
    } catch (err: any) {
      setStatusFeedback({ text: err?.message || 'Failed to download archive.', isError: true });
    } finally {
      setIsDownloadingArchive(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      if (initialTab) {
        setActiveTab(initialTab);
      }
      fetchAllowedUsers();
      if (isAdmin) {
        fetchGuestPinInfo();
        fetchMediaStatus();
      }
    }
  }, [isOpen, initialTab, authToken]);

  useEffect(() => {
    if (isOpen && activeTab === 'media' && isAdmin) {
      fetchMediaStatus();
    }
  }, [isOpen, activeTab]);

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin && !oldPin.trim()) {
      setStatusFeedback({ text: 'Please enter your current PIN.', isError: true });
      return;
    }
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
          targetUserId: isAdmin ? targetUserToChange : currentUser.id,
          oldPin,
          newPin,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update PIN');
      }

      setStatusFeedback({ text: 'PIN updated successfully! Other sessions for this account were signed out.' });
      setOldPin('');
      setNewPin('');
      setConfirmPin('');
      setTimeout(() => setStatusFeedback(null), 3500);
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

          {isAdmin && (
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
          )}

          {isAdmin && (
            <button
              type="button"
              id="tab-settings-media"
              onClick={() => setActiveTab('media')}
              className={`px-3 py-2 text-xs font-semibold rounded-t-lg transition-colors flex items-center gap-1.5 border-b-2 whitespace-nowrap cursor-pointer ${
                activeTab === 'media'
                  ? 'border-amber-700 text-amber-800 dark:text-amber-400 font-bold'
                  : 'border-transparent text-stone-500 hover:text-stone-800 dark:hover:text-stone-200'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Image Optimization</span>
            </button>
          )}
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

                      {isAdmin && !isPrimaryOwner && (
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

              {isAdmin && (
                <div className="pt-3 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between gap-3">
                  <p className="text-[11px] text-stone-500 dark:text-stone-400">
                    Sign out all other devices immediately while keeping this browser signed in.
                  </p>
                  <button
                    type="button"
                    onClick={handleRevokeOtherSessions}
                    disabled={isRevokingSessions}
                    className="shrink-0 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/60 border border-rose-200 dark:border-rose-900 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isRevokingSessions ? 'Revoking...' : 'Revoke Other Sessions'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Change PIN */}
          {activeTab === 'change-pin' && (
            <form onSubmit={handleChangePin} className="space-y-4">
              {isAdmin && (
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
              )}

              {!isAdmin && (
                <div>
                  <label className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1">
                    Current PIN:
                  </label>
                  <input
                    type="password"
                    value={oldPin}
                    onChange={(e) => setOldPin(e.target.value)}
                    placeholder="Enter existing PIN"
                    required
                    className="w-full px-3.5 py-2 text-sm bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl font-mono text-center tracking-widest"
                  />
                </div>
              )}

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
                  disabled={!newPin || newPin !== confirmPin || (!isAdmin && !oldPin)}
                  className="px-5 py-2.5 text-xs font-bold bg-amber-800 hover:bg-amber-900 text-white rounded-xl shadow-xs disabled:opacity-50"
                >
                  Save New PIN
                </button>
              </div>
            </form>
          )}

          {/* TAB 3: Guest PIN Management */}
          {activeTab === 'guest-pin' && isAdmin && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-800/50 space-y-2">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                  <h3 className="font-editorial text-sm font-bold text-stone-900 dark:text-stone-100">
                    Guest Mode Access Control
                  </h3>
                </div>
                <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                  Guests use this PIN to access the library in a restricted, read-only mode without seeing private reading progress or vinyl purchase prices.
                </p>
                <div className="mt-2 text-xs font-medium text-stone-700 dark:text-stone-300">
                  Status:{' '}
                  {guestPinInfo?.defaultPinIsActive ? (
                    <span className="font-bold text-amber-700 dark:text-amber-400">Weak default PIN (1111) is active — please change it</span>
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
                    maxLength={64}
                    value={guestPinInput}
                    onChange={(e) => setGuestPinInput(e.target.value)}
                    placeholder="Enter new 4+ digit PIN"
                    className="w-full px-3.5 py-2.5 text-base bg-stone-50 dark:bg-stone-800 border border-stone-300 dark:border-stone-700 rounded-xl font-mono text-center tracking-widest outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div className="flex items-center justify-end pt-2">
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

          {/* TAB 4: Media Proxy & Image Optimization (Owner Only) */}
          {activeTab === 'media' && currentUser.role === 'admin' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/40 text-xs text-stone-700 dark:text-stone-300 space-y-1.5">
                <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-300">
                  <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <span>Automated Media Optimization Pipeline</span>
                </div>
                <p className="leading-relaxed text-[11px] text-stone-600 dark:text-stone-400">
                  Converts external covers (Google Books, Discogs, BGG, FantLab) into WebP format downscaled to max width 400px at 80% quality compression, stored on local server disk at zero cost and served with instant caching.
                </p>
              </div>

              {isLoadingMedia && !mediaStatus ? (
                <div className="p-8 flex flex-col items-center justify-center gap-2 text-stone-400">
                  <Loader2 className="w-6 h-6 animate-spin text-amber-600" />
                  <span className="text-xs">Loading media optimization statistics...</span>
                </div>
              ) : mediaStatus ? (
                <div className="space-y-4">
                  {/* Overall progress bar */}
                  <div className="p-4 rounded-2xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200/80 dark:border-stone-700/60 space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-stone-900 dark:text-stone-100">Overall Coverage</span>
                      <span className="font-mono font-bold text-amber-700 dark:text-amber-400">
                        {mediaStatus.total > 0
                          ? Math.round((mediaStatus.localized / mediaStatus.total) * 100)
                          : 0}
                        %
                      </span>
                    </div>

                    <div className="w-full bg-stone-200 dark:bg-stone-700 h-2.5 rounded-full overflow-hidden">
                      <div
                        className="bg-amber-600 dark:bg-amber-500 h-full transition-all duration-500 rounded-full"
                        style={{
                          width: `${
                            mediaStatus.total > 0
                              ? Math.min(100, Math.round((mediaStatus.localized / mediaStatus.total) * 100))
                              : 0
                          }%`,
                        }}
                      />
                    </div>

                    <div className="grid grid-cols-4 gap-2 pt-1 text-center">
                      <div className="p-2 rounded-xl bg-white dark:bg-stone-900/60 border border-stone-100 dark:border-stone-800">
                        <div className="text-[10px] text-stone-400 uppercase font-semibold">Total</div>
                        <div className="text-sm font-bold text-stone-800 dark:text-stone-200 font-mono">
                          {mediaStatus.total}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-white dark:bg-stone-900/60 border border-stone-100 dark:border-stone-800">
                        <div className="text-[10px] text-emerald-600 dark:text-emerald-400 uppercase font-semibold">Optimized</div>
                        <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400 font-mono">
                          {mediaStatus.localized}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-white dark:bg-stone-900/60 border border-stone-100 dark:border-stone-800">
                        <div className="text-[10px] text-amber-600 dark:text-amber-400 uppercase font-semibold">Pending</div>
                        <div className="text-sm font-bold text-amber-600 dark:text-amber-400 font-mono">
                          {mediaStatus.pending}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-white dark:bg-stone-900/60 border border-stone-100 dark:border-stone-800">
                        <div className="text-[10px] text-rose-600 dark:text-rose-400 uppercase font-semibold">Failed</div>
                        <div className="text-sm font-bold text-rose-600 dark:text-rose-400 font-mono">
                          {mediaStatus.failed}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Breakdown by collection */}
                  <div className="space-y-2">
                    <h4 className="text-[11px] font-bold text-stone-500 uppercase tracking-wider px-1">
                      By Collection
                    </h4>
                    <div className="grid grid-cols-3 gap-2">
                      {['books', 'vinyls', 'games'].map((colKey) => {
                        const col = mediaStatus.collections?.[colKey] || { total: 0, localized: 0, failed: 0, pending: 0 };
                        const colName = colKey === 'books' ? 'Books' : colKey === 'vinyls' ? 'Vinyls' : 'Games';
                        return (
                          <div
                            key={colKey}
                            className="p-3 rounded-xl bg-stone-50 dark:bg-stone-800/40 border border-stone-200/80 dark:border-stone-700/60"
                          >
                            <div className="text-xs font-bold text-stone-800 dark:text-stone-200 capitalize">
                              {colName}
                            </div>
                            <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-1">
                              <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                                {col.localized}
                              </span>
                              {' / '}
                              <span className="font-mono">{col.total}</span>
                            </div>
                            {col.failed > 0 && (
                              <div className="text-[10px] text-rose-500 mt-0.5">
                                {col.failed} failed
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Active Queue Status */}
                  {mediaStatus.queue && (
                    <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-stone-100/70 dark:bg-stone-800/40 text-[11px] text-stone-500 dark:text-stone-400 font-mono">
                      <span>Queue: {mediaStatus.queue.queueLength} pending</span>
                      <span>Workers: {mediaStatus.queue.activeWorkers} / {mediaStatus.queue.maxConcurrent} active</span>
                    </div>
                  )}

                  {/* Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-100 dark:border-stone-800">
                    <button
                      type="button"
                      onClick={fetchMediaStatus}
                      disabled={isLoadingMedia}
                      className="px-3 py-2 text-xs text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isLoadingMedia ? 'animate-spin' : ''}`} />
                      <span>Refresh</span>
                    </button>

                    <div className="flex flex-wrap items-center gap-2">
                      {mediaStatus.failed > 0 && (
                        <button
                          type="button"
                          onClick={handleRetryFailed}
                          disabled={isRetryingFailed || isDownloadingArchive}
                          className="px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-950/60 rounded-xl border border-rose-200 dark:border-rose-900 transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {isRetryingFailed ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3.5 h-3.5" />
                          )}
                          <span>Retry {mediaStatus.failed} Failed</span>
                        </button>
                      )}

                      <button
                        type="button"
                        id="btn-download-media-archive"
                        onClick={handleDownloadArchive}
                        disabled={isDownloadingArchive || mediaStatus.total === 0}
                        className="px-3.5 py-2 text-xs font-semibold text-stone-800 dark:text-stone-100 bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 rounded-xl border border-stone-300 dark:border-stone-600 transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {isDownloadingArchive ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600 dark:text-amber-400" />
                        ) : (
                          <Download className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                        )}
                        <span>{isDownloadingArchive ? 'Preparing archive...' : 'Download Archive'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleLocalizeAll}
                        disabled={isLocalizingAll || mediaStatus.pending === 0 || isDownloadingArchive}
                        className="px-4 py-2 text-xs font-bold text-white bg-amber-800 hover:bg-amber-900 rounded-xl shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {isLocalizingAll ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        <span>Optimize All Missing</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}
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
