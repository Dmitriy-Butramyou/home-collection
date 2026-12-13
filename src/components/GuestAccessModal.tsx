import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Edit3,
  Eye,
  Loader2,
  Plus,
  Save,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import type { BasicFamily, CollectionSummary, GuestAccount } from '../types';

interface GuestAccessModalProps {
  collections: CollectionSummary[];
  families: BasicFamily[];
  onClose?: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
  embedded?: boolean;
}

export const GuestAccessModal: React.FC<GuestAccessModalProps> = ({
  collections,
  families,
  onClose,
  onNotify,
  embedded = false,
}) => {
  const [guests, setGuests] = useState<GuestAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create / Edit form state
  const [editingGuestId, setEditingGuestId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [familyId, setFamilyId] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [selectedCollections, setSelectedCollections] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const loadGuests = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ guests: GuestAccount[] }>('/api/guests');
      setGuests(res.guests);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load guest accounts.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGuests();
  }, [loadGuests]);

  const resetForm = () => {
    setEditingGuestId(null);
    setUsername('');
    setDisplayName('');
    setPassword('');
    setFamilyId(families[0]?.id || '');
    setIsActive(true);
    setSelectedCollections([]);
    setShowForm(false);
    setError(null);
  };

  const openCreate = () => {
    setEditingGuestId(null);
    setUsername('');
    setDisplayName('');
    setPassword('');
    setFamilyId(families[0]?.id || '');
    setIsActive(true);
    setSelectedCollections([]);
    setShowForm(true);
    setError(null);
  };

  const openEdit = (guest: GuestAccount) => {
    setEditingGuestId(guest.id);
    setUsername(guest.username);
    setDisplayName(guest.displayName);
    setPassword('');
    setFamilyId(guest.familyId || '');
    setIsActive(guest.isActive);
    setSelectedCollections([...guest.collectionIds]);
    setShowForm(true);
    setError(null);
  };

  const toggleCollection = (colId: string) => {
    setSelectedCollections((prev) =>
      prev.includes(colId) ? prev.filter((id) => id !== colId) : [...prev, colId]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      if (editingGuestId) {
        const body: Record<string, unknown> = {
          displayName: displayName.trim(),
          isActive,
          collectionIds: selectedCollections,
        };
        if (password.trim()) {
          body.password = password.trim();
        }
        await apiRequest(`/api/guests/${editingGuestId}`, {
          method: 'PUT',
          body,
        });
        onNotify('Guest account updated.');
      } else {
        await apiRequest('/api/guests', {
          method: 'POST',
          body: {
            username: username.trim(),
            displayName: displayName.trim(),
            password: password.trim(),
            familyId: familyId || null,
            collectionIds: selectedCollections,
          },
        });
        onNotify('Guest account created.');
      }
      resetForm();
      await loadGuests();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save guest account.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (guest: GuestAccount) => {
    if (!window.confirm(`Delete guest account "${guest.displayName}" (@${guest.username})?`)) {
      return;
    }
    try {
      await apiRequest(`/api/guests/${guest.id}`, { method: 'DELETE' });
      await loadGuests();
      onNotify('Guest account deleted.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete guest account.');
    }
  };

  const collectionNameMap = new Map(collections.map((c) => [c.id, c.name]));

  const body = (
    <div className={embedded ? 'space-y-5' : 'flex-1 overflow-y-auto p-6 space-y-5'}>
      {error && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

          {showForm ? (
            <form
              onSubmit={handleSave}
              className="p-4 rounded-2xl bg-stone-50 border border-stone-200 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-stone-700">
                  {editingGuestId ? `Edit Guest (@${username})` : 'New Read-Only Guest Account'}
                </h3>
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs text-stone-500 hover:text-stone-900 cursor-pointer"
                >
                  Cancel
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Display Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Alex (Friend)"
                    required
                    maxLength={64}
                    className="w-full px-3 py-2 bg-white border border-stone-200 rounded-xl text-xs"
                  />
                </div>

                {!editingGuestId && (
                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1">
                      Guest Username <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="e.g. friend_alex"
                      required
                      minLength={2}
                      maxLength={32}
                      className="w-full px-3 py-2 bg-white border border-stone-200 rounded-xl text-xs"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    {editingGuestId ? 'Reset Password / PIN (optional)' : 'Password / PIN'}{' '}
                    {!editingGuestId && <span className="text-rose-500">*</span>}
                  </label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={editingGuestId ? 'Leave blank to keep current' : 'At least 4 characters'}
                    required={!editingGuestId}
                    minLength={password ? 4 : undefined}
                    className="w-full px-3 py-2 bg-white border border-stone-200 rounded-xl text-xs"
                  />
                </div>

                {!editingGuestId && families.length > 0 && (
                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1">
                      Managed By
                    </label>
                    <select
                      value={familyId}
                      onChange={(e) => setFamilyId(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-stone-200 rounded-xl text-xs"
                    >
                      <option value="">Only me (Personal)</option>
                      {families.map((fam) => (
                        <option key={fam.id} value={fam.id}>
                          Shared with Family: {fam.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {editingGuestId && (
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-stone-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="rounded border-stone-300"
                  />
                  Account Active (unchecking immediately revokes guest sessions)
                </label>
              )}

              {/* Collection access checkboxes */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-stone-700">
                  Allowed Collections ({selectedCollections.length} selected)
                </label>
                {collections.length === 0 ? (
                  <p className="text-xs text-stone-400 italic">
                    Create a collection first before granting Guest access.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-1">
                    {collections.map((col) => {
                      const checked = selectedCollections.includes(col.id);
                      return (
                        <label
                          key={col.id}
                          className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-xs cursor-pointer transition-colors ${
                            checked
                              ? 'bg-sky-50 border-sky-300 text-sky-950 font-semibold'
                              : 'bg-white border-stone-200 text-stone-700 hover:bg-stone-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCollection(col.id)}
                            className="rounded border-stone-300"
                          />
                          <span className="truncate">{col.name}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-3.5 py-2 rounded-xl bg-stone-200/70 text-stone-700 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  {saving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  {saving ? 'Saving...' : editingGuestId ? 'Save Guest' : 'Create Guest'}
                </button>
              </div>
            </form>
          ) : (
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-wider text-stone-500">
                Guest Accounts ({guests.length})
              </p>
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                New Guest Account
              </button>
            </div>
          )}

          {/* Guest List */}
          {loading ? (
            <div className="flex justify-center py-8 text-stone-400">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
          ) : guests.length === 0 ? (
            !showForm && (
              <div className="p-8 rounded-2xl bg-stone-50 border border-dashed border-stone-200 text-center space-y-2">
                <Eye className="w-6 h-6 text-stone-400 mx-auto" />
                <p className="text-xs font-medium text-stone-600">
                  No guest accounts yet. Create one to share selected collections read-only with friends or visitors.
                </p>
              </div>
            )
          ) : (
            <div className="space-y-3">
              {guests.map((guest) => (
                <div
                  key={guest.id}
                  className="p-4 rounded-2xl border border-stone-200 bg-white space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm text-stone-900">
                          {guest.displayName}
                        </span>
                        <code className="text-[11px] bg-stone-100 text-stone-600 px-1.5 py-0.5 rounded">
                          @{guest.username}
                        </code>
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                            guest.isActive
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-stone-100 text-stone-500 border border-stone-200'
                          }`}
                        >
                          {guest.isActive ? 'Active' : 'Disabled'}
                        </span>
                      </div>
                      {guest.familyName && (
                        <p className="text-[11px] text-stone-400 mt-0.5">
                          Managed by family: {guest.familyName}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(guest)}
                        className="p-1.5 rounded-lg text-stone-500 hover:text-stone-900 hover:bg-stone-100 cursor-pointer"
                        title="Edit guest"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(guest)}
                        className="p-1.5 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Delete guest"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {guest.collectionIds.length === 0 ? (
                      <span className="text-[11px] text-stone-400 italic">
                        No collections granted yet
                      </span>
                    ) : (
                      guest.collectionIds.map((colId) => (
                        <span
                          key={colId}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-200 text-[11px] font-medium"
                        >
                          <Eye className="w-3 h-3" />
                          {collectionNameMap.get(colId) || 'Collection'}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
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
            <div className="w-9 h-9 rounded-xl bg-sky-100 text-sky-800 flex items-center justify-center">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-editorial text-2xl font-semibold text-stone-900">
                Read-Only Guest Access
              </h2>
              <p className="text-xs text-stone-500">
                Create named Guest logins scoped to exact collections. Guests enter their username and password on the Sign In screen and only receive read-only access without hidden fields or member statuses.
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
