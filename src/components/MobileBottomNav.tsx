import React from 'react';
import { Home, Settings } from 'lucide-react';
import { renderCollectionIcon } from '../lib/collectionUi';
import type { AuthPrincipal, CollectionSummary } from '../types';
import type { SettingsTab } from './SettingsPage';

export interface MobileBottomNavProps {
  principal: AuthPrincipal;
  tabCollections: CollectionSummary[];
  activeCollectionId: string | null;
  activeSettingsTab: SettingsTab | null;
  pendingUsersCount?: number;
  onGoHome: () => void;
  onSelectCollection: (id: string) => void;
  onOpenSettings: (tab?: SettingsTab) => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  principal,
  tabCollections,
  activeCollectionId,
  activeSettingsTab,
  pendingUsersCount = 0,
  onGoHome,
  onSelectCollection,
  onOpenSettings,
}) => {
  const isHomeActive = !activeCollectionId && !activeSettingsTab;
  const isSettingsActive = Boolean(activeSettingsTab);
  const showSettings = principal.type === 'user';
  const showPendingBadge = Boolean(principal.isAdmin && pendingUsersCount > 0);

  return (
    <div className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-[#FAF9F6]/95 backdrop-blur-md border-t border-stone-200/90 pb-[env(safe-area-inset-bottom)]">
      <nav
        aria-label="Mobile navigation"
        className="h-16 px-1.5 overflow-x-auto no-scrollbar"
      >
        <div className="flex items-stretch justify-around min-w-full w-max h-full gap-0.5">
          {/* Home */}
          <button
            type="button"
            onClick={onGoHome}
            aria-current={isHomeActive ? 'page' : undefined}
            className="min-w-[64px] flex-1 max-w-[120px] shrink-0 flex flex-col items-center justify-center gap-1 px-1.5 cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-900/25 focus-visible:ring-inset"
          >
            <span
              className={`inline-flex items-center justify-center rounded-full px-3 py-1 transition-colors ${
                isHomeActive
                  ? 'bg-stone-900 text-amber-300 shadow-2xs'
                  : 'text-stone-500'
              }`}
            >
              <Home className="w-4 h-4" />
            </span>
            <span
              className={`text-[10px] leading-tight truncate max-w-full ${
                isHomeActive ? 'font-bold text-stone-900' : 'font-medium text-stone-500'
              }`}
            >
              Home
            </span>
          </button>

          {/* Visible Collection Tabs */}
          {tabCollections.map((col) => {
            const isActive = !activeSettingsTab && activeCollectionId === col.id;
            return (
              <button
                key={col.id}
                type="button"
                onClick={() => onSelectCollection(col.id)}
                aria-current={isActive ? 'page' : undefined}
                title={col.name}
                className="min-w-[64px] flex-1 max-w-[120px] shrink-0 flex flex-col items-center justify-center gap-1 px-1.5 cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-900/25 focus-visible:ring-inset"
              >
                <span
                  className={`inline-flex items-center justify-center rounded-full px-3 py-1 transition-colors ${
                    isActive
                      ? 'bg-stone-900 text-amber-300 shadow-2xs'
                      : 'text-stone-500'
                  }`}
                >
                  {renderCollectionIcon(col.icon, 'w-4 h-4')}
                </span>
                <span
                  className={`text-[10px] leading-tight truncate max-w-full ${
                    isActive ? 'font-bold text-stone-900' : 'font-medium text-stone-500'
                  }`}
                >
                  {col.name}
                </span>
              </button>
            );
          })}

          {/* Settings (Registered Users Only) */}
          {showSettings && (
            <button
              type="button"
              onClick={() => onOpenSettings('account')}
              aria-current={isSettingsActive ? 'page' : undefined}
              className="min-w-[64px] flex-1 max-w-[120px] shrink-0 flex flex-col items-center justify-center gap-1 px-1.5 cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-stone-900/25 focus-visible:ring-inset"
            >
              <span
                className={`relative inline-flex items-center justify-center rounded-full px-3 py-1 transition-colors ${
                  isSettingsActive
                    ? 'bg-stone-900 text-amber-300 shadow-2xs'
                    : 'text-stone-500'
                }`}
              >
                <Settings className="w-4 h-4" />
                {showPendingBadge && (
                  <span
                    className="absolute -top-0.5 right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white text-[9px] font-bold flex items-center justify-center leading-none shadow-2xs"
                    aria-label={`${pendingUsersCount} pending account approvals`}
                  >
                    {pendingUsersCount > 99 ? '99+' : pendingUsersCount}
                  </span>
                )}
              </span>
              <span
                className={`text-[10px] leading-tight truncate max-w-full ${
                  isSettingsActive
                    ? 'font-bold text-stone-900'
                    : 'font-medium text-stone-500'
                }`}
              >
                Settings
              </span>
            </button>
          )}
        </div>
      </nav>
    </div>
  );
};
