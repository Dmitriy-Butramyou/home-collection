import React, { useState } from 'react';
import { Calendar, Check } from 'lucide-react';
import { getAccentStyle } from '../lib/collectionUi';
import type { MemberStatusEntry, StatusLabel } from '../types';

interface MemberStatusTrackersProps {
  trackerName: string;
  statuses: MemberStatusEntry[];
  statusLabels: StatusLabel[];
  canEdit: boolean;
  compact?: boolean;
  onUpdateStatus: (
    userId: string,
    statusLabelId: string,
    completedAt?: string | null
  ) => Promise<void> | void;
}

export const MemberStatusTrackers: React.FC<MemberStatusTrackersProps> = ({
  trackerName,
  statuses,
  statusLabels,
  canEdit,
  compact = false,
  onUpdateStatus,
}) => {
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  if (statuses.length === 0 || statusLabels.length === 0) return null;

  const handleSelect = async (
    userId: string,
    labelId: string,
    completedAt?: string | null
  ) => {
    if (!canEdit || busyUserId) return;
    setBusyUserId(userId);
    try {
      await onUpdateStatus(userId, labelId, completedAt);
    } finally {
      setBusyUserId(null);
    }
  };

  const handleCycle = async (e: React.MouseEvent, entry: MemberStatusEntry) => {
    e.stopPropagation();
    if (!canEdit || statusLabels.length === 0) return;
    const currentIdx = statusLabels.findIndex((l) => l.id === entry.statusLabelId);
    const nextLabel = statusLabels[(currentIdx + 1) % statusLabels.length];
    if (nextLabel?.id) {
      await handleSelect(
        entry.userId,
        nextLabel.id,
        nextLabel.tracksCompletionDate ? new Date().toISOString().slice(0, 10) : null
      );
    }
  };

  if (compact) {
    return (
      <div className="flex flex-wrap gap-1 sm:gap-1.5 pt-2 border-t border-stone-100 min-w-0">
        {statuses.map((entry) => {
          const style = getAccentStyle(entry.statusColor);
          return (
            <button
              key={entry.userId}
              type="button"
              disabled={!canEdit || busyUserId === entry.userId}
              onClick={(e) => handleCycle(e, entry)}
              title={
                canEdit
                  ? `${entry.displayName}: ${entry.statusLabel || 'Unset'} (click to cycle)`
                  : `${entry.displayName}: ${entry.statusLabel || 'Unset'}`
              }
              className={`inline-flex items-center gap-1 sm:gap-1.5 max-w-full min-w-0 px-2 py-0.5 rounded-full border text-[10px] sm:text-[11px] font-medium transition-all ${style.badgeBg} ${style.badgeText} ${style.badgeBorder} ${
                canEdit ? 'hover:brightness-95 cursor-pointer' : 'cursor-default'
              } ${busyUserId === entry.userId ? 'opacity-60' : ''}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${style.dot}`} />
              <span className="font-semibold truncate max-w-[60px] sm:max-w-[70px] shrink-0">
                {entry.displayName}:
              </span>
              <span className="truncate min-w-0">{entry.statusLabel || '—'}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="space-y-3 bg-stone-50/80 border border-stone-200/80 rounded-2xl p-4">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-bold uppercase tracking-wider text-stone-700">
          {trackerName || 'Status'}
        </h4>
        <span className="text-[11px] text-stone-400">
          {statuses.length} {statuses.length === 1 ? 'member' : 'members'}
        </span>
      </div>

      <div className="space-y-3">
        {statuses.map((entry) => {
          const isBusy = busyUserId === entry.userId;
          return (
            <div
              key={entry.userId}
              className="bg-white border border-stone-200/70 rounded-xl p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-6 h-6 rounded-full bg-stone-900 text-white text-[10px] font-bold flex items-center justify-center uppercase shrink-0">
                    {entry.displayName.slice(0, 1)}
                  </span>
                  <span className="text-xs font-semibold text-stone-900 truncate">
                    {entry.displayName}
                  </span>
                </div>

                {entry.tracksCompletionDate && (
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-stone-500">
                    <Calendar className="w-3.5 h-3.5 text-stone-400" />
                    <input
                      type="date"
                      value={entry.completedAt || ''}
                      disabled={!canEdit || isBusy || !entry.statusLabelId}
                      onChange={(e) => {
                        if (entry.statusLabelId) {
                          handleSelect(entry.userId, entry.statusLabelId, e.target.value || null);
                        }
                      }}
                      className="text-[11px] bg-stone-50 border border-stone-200 rounded-lg px-2 py-0.5 text-stone-700 focus:outline-none focus:ring-1 focus:ring-stone-400"
                    />
                  </label>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {statusLabels.map((label) => {
                  if (!label.id) return null;
                  const active = entry.statusLabelId === label.id;
                  const style = getAccentStyle(label.color);
                  return (
                    <button
                      key={label.id}
                      type="button"
                      disabled={!canEdit || isBusy}
                      onClick={() =>
                        handleSelect(
                          entry.userId,
                          label.id!,
                          label.tracksCompletionDate
                            ? entry.completedAt || new Date().toISOString().slice(0, 10)
                            : null
                        )
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium transition-all ${
                        active
                          ? `${style.badgeBg} ${style.badgeText} ${style.badgeBorder} ring-1 ${style.ring}`
                          : 'bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100'
                      } ${canEdit ? 'cursor-pointer' : 'cursor-default'}`}
                    >
                      {active && <Check className="w-3 h-3" />}
                      {label.label}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
