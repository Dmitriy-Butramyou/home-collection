import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  Plus,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import type { Family } from '../types';

interface FamilyModalProps {
  onClose?: () => void;
  onFamiliesChanged: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
  embedded?: boolean;
}

export const FamilyModal: React.FC<FamilyModalProps> = ({
  onClose,
  onFamiliesChanged,
  onNotify,
  embedded = false,
}) => {
  const [families, setFamilies] = useState<Family[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newFamilyName, setNewFamilyName] = useState('');
  const [creating, setCreating] = useState(false);

  const [joinCode, setJoinCode] = useState('');
  const [joining, setJoining] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyFamilyId, setBusyFamilyId] = useState<string | null>(null);

  const loadFamilies = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ families: Family[] }>('/api/families');
      setFamilies(res.families);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load families.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFamilies();
  }, [loadFamilies]);

  const handleCreateFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFamilyName.trim()) return;
    setCreating(true);
    setError(null);
    try {
      await apiRequest('/api/families', {
        method: 'POST',
        body: { name: newFamilyName.trim() },
      });
      setNewFamilyName('');
      await loadFamilies();
      onFamiliesChanged();
      onNotify('Family created!');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create family.');
    } finally {
      setCreating(false);
    }
  };

  const handleJoinFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setJoining(true);
    setError(null);
    try {
      const res = await apiRequest<{ family: Family; alreadyMember: boolean }>(
        '/api/families/join',
        {
          method: 'POST',
          body: { code: joinCode.trim() },
        }
      );
      setJoinCode('');
      await loadFamilies();
      onFamiliesChanged();
      onNotify(
        res.alreadyMember
          ? `You are already a member of ${res.family.name}.`
          : `Joined ${res.family.name}! Shared collections are now visible.`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to join family.');
    } finally {
      setJoining(false);
    }
  };

  const handleCreateInvite = async (familyId: string) => {
    setBusyFamilyId(familyId);
    setError(null);
    try {
      await apiRequest(`/api/families/${familyId}/invites`, {
        method: 'POST',
        body: { expiresInDays: 30 },
      });
      await loadFamilies();
      onNotify('Invite code generated.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to generate invite.');
    } finally {
      setBusyFamilyId(null);
    }
  };

  const handleRevokeInvite = async (familyId: string, inviteId: string) => {
    setBusyFamilyId(familyId);
    setError(null);
    try {
      await apiRequest(`/api/families/${familyId}/invites/${inviteId}`, {
        method: 'DELETE',
      });
      await loadFamilies();
      onNotify('Invite code revoked.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to revoke invite.');
    } finally {
      setBusyFamilyId(null);
    }
  };

  const handleLeaveFamily = async (family: Family) => {
    if (!window.confirm(`Leave "${family.name}"? You will lose access to shared collections owned by other members.`)) {
      return;
    }
    setBusyFamilyId(family.id);
    setError(null);
    try {
      await apiRequest(`/api/families/${family.id}/leave`, {
        method: 'DELETE',
      });
      await loadFamilies();
      onFamiliesChanged();
      onNotify(`Left ${family.name}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to leave family.');
    } finally {
      setBusyFamilyId(null);
    }
  };

  const copyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      onNotify('Could not copy automatically. Please copy manually.', 'error');
    }
  };

  const body = (
    <div className={embedded ? 'space-y-6' : 'flex-1 overflow-y-auto p-6 space-y-6'}>
      {error && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

          {/* Create & Join Forms */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <form
              onSubmit={handleCreateFamily}
              className="p-4 rounded-2xl bg-stone-50 border border-stone-200/80 space-y-2.5"
            >
              <label className="text-xs font-bold uppercase tracking-wider text-stone-600 flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5" />
                Create a Family
              </label>
              <input
                type="text"
                value={newFamilyName}
                onChange={(e) => setNewFamilyName(e.target.value)}
                placeholder="e.g. The Butramyou Household"
                maxLength={80}
                className="w-full px-3 py-2 bg-white border border-stone-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-stone-900/15"
              />
              <button
                type="submit"
                disabled={creating || !newFamilyName.trim()}
                className="w-full py-2 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {creating ? 'Creating...' : 'Create Family'}
              </button>
            </form>

            <form
              onSubmit={handleJoinFamily}
              className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200/80 space-y-2.5"
            >
              <label className="text-xs font-bold uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                <UserPlus className="w-3.5 h-3.5" />
                Join via Invite Code
              </label>
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                placeholder="Paste invite code..."
                className="w-full px-3 py-2 bg-white border border-amber-200 rounded-xl text-xs font-mono focus:outline-none focus:ring-2 focus:ring-amber-500/20"
              />
              <button
                type="submit"
                disabled={joining || !joinCode.trim()}
                className="w-full py-2 rounded-xl bg-amber-800 hover:bg-amber-900 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {joining ? 'Joining...' : 'Join Family'}
              </button>
            </form>
          </div>

          {/* Family List */}
          <div className="space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-stone-500">
              Your Families ({families.length})
            </h3>

            {loading ? (
              <div className="flex items-center justify-center py-8 text-stone-400">
                <Loader2 className="w-5 h-5 animate-spin" />
              </div>
            ) : families.length === 0 ? (
              <p className="text-xs text-stone-500 bg-stone-50 border border-dashed border-stone-200 rounded-2xl p-6 text-center">
                You haven&apos;t joined a family yet. Create one above or paste an invite code from a family member.
              </p>
            ) : (
              families.map((family) => (
                <div
                  key={family.id}
                  className="border border-stone-200 rounded-2xl p-4 space-y-4 bg-white"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="font-editorial text-2xl font-semibold text-stone-900">
                        {family.name}
                      </h4>
                      <p className="text-[11px] text-stone-400">
                        {family.members.length} {family.members.length === 1 ? 'member' : 'members'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyFamilyId === family.id}
                      onClick={() => handleLeaveFamily(family)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Leave
                    </button>
                  </div>

                  {/* Members */}
                  <div className="flex flex-wrap gap-1.5">
                    {family.members.map((m) => (
                      <span
                        key={m.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-stone-100 text-stone-800 text-xs font-medium"
                      >
                        <span className="w-4 h-4 rounded-full bg-stone-800 text-white text-[9px] font-bold flex items-center justify-center uppercase">
                          {m.displayName.slice(0, 1)}
                        </span>
                        {m.displayName}
                        <span className="text-stone-400 text-[11px]">@{m.username}</span>
                      </span>
                    ))}
                  </div>

                  {/* Invites */}
                  <div className="pt-3 border-t border-stone-100 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-stone-700 flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5 text-amber-700" />
                        Active Invite Codes
                      </span>
                      <button
                        type="button"
                        disabled={busyFamilyId === family.id}
                        onClick={() => handleCreateInvite(family.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        Generate Code
                      </button>
                    </div>

                    {family.invites.length === 0 ? (
                      <p className="text-[11px] text-stone-400 italic">
                        No active invite codes. Generate one to invite someone into this family.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {family.invites.map((inv) => {
                          const shareUrl = `${window.location.origin}/?invite=${encodeURIComponent(inv.code)}`;
                          return (
                            <div
                              key={inv.id}
                              className="flex flex-wrap items-center justify-between gap-2 bg-stone-50 border border-stone-200/80 rounded-xl px-3 py-2"
                            >
                              <code className="text-xs font-mono font-bold text-stone-800">
                                {inv.code}
                              </code>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => copyText(inv.code, `code-${inv.id}`)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-stone-200 hover:bg-stone-100 text-[11px] font-semibold text-stone-700 cursor-pointer"
                                >
                                  {copiedId === `code-${inv.id}` ? (
                                    <Check className="w-3 h-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                  Code
                                </button>
                                <button
                                  type="button"
                                  onClick={() => copyText(shareUrl, `link-${inv.id}`)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-stone-200 hover:bg-stone-100 text-[11px] font-semibold text-stone-700 cursor-pointer"
                                >
                                  {copiedId === `link-${inv.id}` ? (
                                    <Check className="w-3 h-3 text-emerald-600" />
                                  ) : (
                                    <Link2 className="w-3 h-3" />
                                  )}
                                  Invite Link
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRevokeInvite(family.id, inv.id)}
                                  className="p-1 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  title="Revoke invite"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              ))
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
        className="bg-white border border-stone-200 rounded-3xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-stone-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-editorial text-2xl font-semibold text-stone-900">
                Families &amp; Invite Codes
              </h2>
              <p className="text-xs text-stone-500">
                Every family member sees shared collections, can edit structure/items, and gets their own status tracker.
              </p>
            </div>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-stone-400 hover:text-stone-900 hover:bg-stone-100 cursor-pointer"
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
