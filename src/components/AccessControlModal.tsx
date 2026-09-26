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
  Download,
  FileSpreadsheet,
  Loader2,
  Database,
  CheckCircle2,
} from 'lucide-react';

interface AccessControlModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: AuthUser;
  authToken: string;
  onLogout: () => void;
  onUserListChanged?: () => void;
  totalBooks?: number;
  initialTab?: 'users' | 'export' | 'change-pin' | 'add-user';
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
  const [activeTab, setActiveTab] = useState<'users' | 'export' | 'change-pin' | 'add-user'>(initialTab);
  const [users, setUsers] = useState<AllowedUserData[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<{ text: string; isError?: boolean } | null>(null);

  // CSV export state
  const [isExporting, setIsExporting] = useState(false);
  const [lastExportInfo, setLastExportInfo] = useState<{ filename: string; count: string; time: string } | null>(null);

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
      if (initialTab) {
        setActiveTab(initialTab);
      }
      fetchAllowedUsers();
    }
  }, [isOpen, initialTab, authToken]);

  const handleExportCsv = async () => {
    setIsExporting(true);
    setStatusFeedback({ text: 'Querying Firestore database & generating CSV...' });
    try {
      const res = await fetch('/api/books/export-csv', {
        headers: { Authorization: `Bearer ${authToken}` },
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to export library to CSV');
      }

      const blob = await res.blob();
      const count = res.headers.get('X-Books-Count') || (totalBooks ? String(totalBooks) : '');
      const today = new Date().toISOString().split('T')[0];
      const filename = `home_library_${today}.csv`;

      // Trigger automatic browser download
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);

      const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      setLastExportInfo({ filename, count, time: timeStr });
      setStatusFeedback({ text: `Exported ${count ? count + ' books' : 'database'} successfully to ${filename}!` });
      setTimeout(() => setStatusFeedback(null), 4000);
    } catch (err: any) {
      setStatusFeedback({ text: err.message || 'Export failed', isError: true });
    } finally {
      setIsExporting(false);
    }
  };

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
                Library Settings & Export
              </h2>
              <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                Manage access, PIN security, and export your database to CSV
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
            id="tab-settings-export"
            onClick={() => setActiveTab('export')}
            className={`px-3 py-2 text-xs font-semibold rounded-t-lg transition-colors flex items-center gap-1.5 border-b-2 whitespace-nowrap cursor-pointer ${
              activeTab === 'export'
                ? 'border-amber-700 text-amber-800 dark:text-amber-400 font-bold'
                : 'border-transparent text-stone-500 hover:text-stone-800 dark:hover:text-stone-200'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Export CSV</span>
          </button>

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
            id="tab-settings-invite"
            onClick={() => setActiveTab('add-user')}
            className={`px-3 py-2 text-xs font-semibold rounded-t-lg transition-colors flex items-center gap-1.5 border-b-2 whitespace-nowrap cursor-pointer ${
              activeTab === 'add-user'
                ? 'border-amber-700 text-amber-800 dark:text-amber-400 font-bold'
                : 'border-transparent text-stone-500 hover:text-stone-800 dark:hover:text-stone-200'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Invite Person</span>
          </button>
        </div>

        {/* Tab Contents */}
        <div className="p-6">
          {/* TAB: Export to CSV (Requested Feature) */}
          {activeTab === 'export' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-800/50 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-emerald-600 dark:bg-emerald-700 text-white flex items-center justify-center shadow-xs">
                      <FileSpreadsheet className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-editorial text-base font-bold text-stone-900 dark:text-stone-100">
                        Export Library to CSV
                      </h3>
                      <p className="text-xs text-stone-600 dark:text-stone-400">
                        Get current data directly from Cloud Firestore database
                      </p>
                    </div>
                  </div>

                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                    <Database className="w-3 h-3" />
                    Live DB
                  </span>
                </div>

                <p className="text-xs text-stone-600 dark:text-stone-300 leading-relaxed">
                  Click the button below to retrieve the most up-to-date collection of books directly from the database and download an Excel/Google Sheets-compatible CSV file.
                </p>

                <div className="pt-2 border-t border-amber-200/60 dark:border-amber-900/40 grid grid-cols-2 gap-2 text-[11px] text-stone-600 dark:text-stone-400">
                  <div className="flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>UTF-8 BOM (Cyrillic safe in Excel)</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>Dima & Masha reading statuses</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>Sorted by Author & Title</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>ISBN, Genres & Dates included</span>
                  </div>
                </div>

                {/* Main Action Button */}
                <div className="pt-2">
                  <button
                    type="button"
                    id="btn-export-db-csv"
                    onClick={handleExportCsv}
                    disabled={isExporting}
                    className="w-full py-3 px-4 rounded-xl bg-amber-700 hover:bg-amber-800 active:scale-[0.99] text-white font-bold text-xs shadow-md flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60"
                  >
                    {isExporting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Querying Firestore DB & Generating CSV...</span>
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4" />
                        <span>Get Current Data from DB and Export as CSV</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Last Export Banner */}
              {lastExportInfo && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs flex items-center justify-between gap-3 text-emerald-900 dark:text-emerald-300">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <div>
                      <span className="font-semibold">{lastExportInfo.filename}</span>
                      <span className="text-[11px] block text-emerald-700 dark:text-emerald-400">
                        {lastExportInfo.count ? `${lastExportInfo.count} books exported` : 'Exported'} at {lastExportInfo.time}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    disabled={isExporting}
                    className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 cursor-pointer"
                  >
                    Download Again
                  </button>
                </div>
              )}

              {/* Schema breakdown note */}
              <div className="text-[11px] text-stone-500 dark:text-stone-400 bg-stone-50 dark:bg-stone-800/50 p-3 rounded-xl border border-stone-200 dark:border-stone-800">
                <span className="font-semibold text-stone-700 dark:text-stone-300 block mb-1">
                  Exported CSV Columns:
                </span>
                Author, Title, Language, Genre, Dima Status, Dima Date Finished, Masha Status, Masha Date Finished, ISBN, Notes, Cover URL, ID, Created At, Updated At.
              </div>
            </div>
          )}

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

        {/* Footer with Lock App / Logout and Quick Export */}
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

          <div className="flex items-center gap-2">
            <button
              type="button"
              id="btn-footer-export-csv"
              onClick={handleExportCsv}
              disabled={isExporting}
              className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-100/70 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/60 rounded-xl transition-colors cursor-pointer border border-amber-200/80 dark:border-amber-800/60 disabled:opacity-60"
              title="Get current data from DB and export as CSV"
            >
              {isExporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />}
              <span>Export CSV</span>
            </button>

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
    </div>
  );
};
