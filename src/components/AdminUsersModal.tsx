import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  KeyRound,
  Loader2,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import type { AdminUserRecord, ApprovalStatus } from '../types';

interface AdminUsersModalProps {
  currentUserId: string;
  onClose?: () => void;
  onPendingCountChanged: (nextPendingCount: number) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
  embedded?: boolean;
}

type StatusFilter = 'pending' | 'approved' | 'rejected' | 'all';

export const AdminUsersModal: React.FC<AdminUsersModalProps> = ({
  currentUserId,
  onClose,
  onPendingCountChanged,
  onNotify,
  embedded = false,
}) => {
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [counts, setCounts] = useState({ total: 0, pending: 0, approved: 0, rejected: 0 });
  const [filter, setFilter] = useState<StatusFilter>('pending');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Inline password reset state
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{
        users: AdminUserRecord[];
        counts: { total: number; pending: number; approved: number; rejected: number };
      }>('/api/admin/users', { bypassLocalGuest: true });
      setUsers(res.users);
      setCounts(res.counts);
      onPendingCountChanged(res.counts.pending);
      if (res.counts.pending === 0) {
        setFilter((prev) => (prev === 'pending' ? 'all' : prev));
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load users.');
    } finally {
      setLoading(false);
    }
  }, [onPendingCountChanged]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleSetApproval = async (user: AdminUserRecord, status: ApprovalStatus) => {
    setBusyId(user.id);
    setError(null);
    try {
      await apiRequest(`/api/admin/users/${user.id}/approval`, {
        method: 'PATCH',
        bypassLocalGuest: true,
        body: { status },
      });
      onNotify(
        status === 'approved'
          ? `Approved ${user.displayName} (@${user.username}).`
          : status === 'rejected'
            ? `Revoked access for @${user.username}.`
            : `Moved @${user.username} back to pending.`
      );
      await loadUsers();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update approval status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleAdmin = async (user: AdminUserRecord) => {
    setBusyId(user.id);
    setError(null);
    try {
      await apiRequest(`/api/admin/users/${user.id}/role`, {
        method: 'PATCH',
        bypassLocalGuest: true,
        body: { isAdmin: !user.isAdmin },
      });
      onNotify(
        !user.isAdmin
          ? `Granted admin role to @${user.username}.`
          : `Removed admin role from @${user.username}.`
      );
      await loadUsers();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update role.');
    } finally {
      setBusyId(null);
    }
  };

  const handleResetPassword = async (e: React.FormEvent, user: AdminUserRecord) => {
    e.preventDefault();
    if (resetPasswordValue.trim().length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    setBusyId(user.id);
    setError(null);
    try {
      await apiRequest(`/api/admin/users/${user.id}/reset-password`, {
        method: 'POST',
        bypassLocalGuest: true,
        body: { password: resetPasswordValue.trim() },
      });
      setResetTargetId(null);
      setResetPasswordValue('');
      onNotify(`Password reset for @${user.username}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to reset password.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteUser = async (user: AdminUserRecord) => {
    if (!window.confirm(`Permanently delete user @${user.username}? This cannot be undone.`)) {
      return;
    }
    setBusyId(user.id);
    setError(null);
    try {
      await apiRequest(`/api/admin/users/${user.id}`, {
        method: 'DELETE',
        bypassLocalGuest: true,
      });
      onNotify(`Deleted user @${user.username}.`);
      await loadUsers();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete user.');
    } finally {
      setBusyId(null);
    }
  };

  const visibleUsers =
    filter === 'all' ? users : users.filter((u) => u.approvalStatus === filter);

  const body = (
    <div className={embedded ? 'space-y-4' : 'flex-1 flex flex-col overflow-hidden'}>
      {/* Filter Tabs */}
      <div
        className={
          embedded
            ? 'flex flex-wrap gap-1.5'
            : 'px-6 pt-4 pb-2 flex flex-wrap gap-1.5 border-b border-stone-100 bg-stone-50/50'
        }
      >
        {(
          [
            { id: 'pending', label: 'Pending', count: counts.pending },
            { id: 'approved', label: 'Approved', count: counts.approved },
            { id: 'rejected', label: 'Rejected', count: counts.rejected },
            { id: 'all', label: 'All Users', count: counts.total },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
              filter === tab.id
                ? 'bg-stone-900 text-white shadow-xs'
                : 'bg-white border border-stone-200 text-stone-600 hover:text-stone-900'
            }`}
          >
            <span>{tab.label}</span>
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                filter === tab.id
                  ? 'bg-white/20 text-white'
                  : tab.id === 'pending' && tab.count > 0
                    ? 'bg-amber-100 text-amber-900'
                    : 'bg-stone-100 text-stone-600'
              }`}
            >
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      {/* Body */}
      <div className={embedded ? 'space-y-4' : 'flex-1 overflow-y-auto p-6 space-y-4'}>
          {error && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-stone-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading users...
            </div>
          ) : visibleUsers.length === 0 ? (
            <div className="py-10 text-center space-y-1.5 border border-dashed border-stone-200 rounded-2xl">
              <p className="text-sm font-semibold text-stone-700">
                {filter === 'pending'
                  ? 'No pending account requests'
                  : 'No users in this category'}
              </p>
              <p className="text-xs text-stone-400">
                {filter === 'pending'
                  ? 'New registrations will appear here for your approval.'
                  : 'Switch tabs above to see other accounts.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {visibleUsers.map((user) => {
                const isSelf = user.id === currentUserId;
                const isBusy = busyId === user.id;
                const isResetting = resetTargetId === user.id;

                return (
                  <div
                    key={user.id}
                    className="p-4 rounded-2xl border border-stone-200/90 bg-white space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-sm text-stone-900 truncate">
                            {user.displayName}
                          </span>
                          <span className="text-xs font-mono text-stone-500">
                            @{user.username}
                          </span>
                          {isSelf && (
                            <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-stone-100 text-stone-600">
                              You
                            </span>
                          )}
                          {user.isAdmin && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                              <ShieldCheck className="w-3 h-3" />
                              Admin
                            </span>
                          )}
                          {user.approvalStatus === 'pending' && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">
                              <Clock className="w-3 h-3" />
                              Pending
                            </span>
                          )}
                          {user.approvalStatus === 'approved' && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                              <CheckCircle2 className="w-3 h-3" />
                              Approved
                            </span>
                          )}
                          {user.approvalStatus === 'rejected' && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-rose-50 text-rose-800 border border-rose-200">
                              <XCircle className="w-3 h-3" />
                              Rejected
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-stone-500 truncate">
                          {user.email} · Joined {new Date(user.createdAt).toLocaleDateString()}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {user.approvalStatus !== 'approved' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleSetApproval(user, 'approved')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Approve
                          </button>
                        )}

                        {!isSelf && user.approvalStatus !== 'rejected' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleSetApproval(user, 'rejected')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-50 text-rose-800 text-xs font-semibold cursor-pointer"
                          >
                            <UserX className="w-3.5 h-3.5" />
                            {user.approvalStatus === 'pending' ? 'Reject' : 'Revoke'}
                          </button>
                        )}

                        {!isSelf && user.approvalStatus === 'approved' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleAdmin(user)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 disabled:opacity-50 text-stone-700 text-xs font-semibold cursor-pointer"
                            title={user.isAdmin ? 'Remove Admin Role' : 'Grant Admin Role'}
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            {user.isAdmin ? 'Demote' : 'Make Admin'}
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            if (isResetting) {
                              setResetTargetId(null);
                              setResetPasswordValue('');
                            } else {
                              setResetTargetId(user.id);
                              setResetPasswordValue('');
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-stone-200 hover:bg-stone-50 disabled:opacity-50 text-stone-700 text-xs font-semibold cursor-pointer"
                          title="Reset Password"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          Reset PW
                        </button>

                        {!isSelf && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDeleteUser(user)}
                            className="p-1.5 rounded-xl text-stone-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
                            title="Delete User"
                            aria-label={`Delete ${user.username}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isResetting && (
                      <form
                        onSubmit={(e) => handleResetPassword(e, user)}
                        className="pt-3 border-t border-stone-100 flex flex-col sm:flex-row gap-2 items-stretch sm:items-center"
                      >
                        <input
                          type="password"
                          value={resetPasswordValue}
                          onChange={(e) => setResetPasswordValue(e.target.value)}
                          placeholder={`New password for @${user.username} (min 6 chars)`}
                          minLength={6}
                          maxLength={128}
                          required
                          className="flex-1 px-3 py-2 rounded-xl bg-stone-50 border border-stone-200 text-xs focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:bg-white"
                        />
                        <div className="flex items-center gap-1.5">
                          <button
                            type="submit"
                            disabled={isBusy}
                            className="px-3 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                          >
                            Save Password
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setResetTargetId(null);
                              setResetPasswordValue('');
                            }}
                            className="px-3 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
    </div>
  );

  if (embedded) {
    return body;
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-stone-950/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white border border-stone-200 rounded-3xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-stone-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-editorial text-2xl font-semibold text-stone-900">
                User Approvals &amp; Admin
              </h2>
              <p className="text-xs text-stone-500">
                Approve new registrations, manage administrator access, or reset user passwords.
              </p>
            </div>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-stone-400 hover:text-stone-900 hover:bg-stone-100 cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
        {body}
      </div>
    </div>
  );
};
