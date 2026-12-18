import React from 'react';
import {
  ChevronDown,
  ChevronRight,
  Eye,
  HardDrive,
  Layers,
  LogOut,
  Plus,
  UserPlus,
} from 'lucide-react';
import type { AuthPrincipal, CollectionSummary } from '../types';
import { renderCollectionIcon } from '../lib/collectionUi';
import { SETTINGS_TAB_META, type SettingsTab } from './SettingsPage';

interface NavbarProps {
  principal: AuthPrincipal;
  tabCollections?: CollectionSummary[];
  activeCollectionId?: string | null;
  activeCollectionName?: string | null;
  activeSettingsTab?: SettingsTab | null;
  pendingUsersCount?: number;
  canAddItem?: boolean;
  onAddItem?: () => void;
  onGoHome: () => void;
  onSelectCollection?: (id: string) => void;
  onOpenSettings?: (tab?: SettingsTab) => void;
  onPromptSignUp?: () => void;
  onLogout: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  principal,
  tabCollections,
  activeCollectionId = null,
  activeCollectionName,
  activeSettingsTab = null,
  pendingUsersCount = 0,
  canAddItem = false,
  onAddItem,
  onGoHome,
  onSelectCollection,
  onOpenSettings,
  onPromptSignUp,
  onLogout,
}) => {
  const isReadOnlyGuest = principal.type === 'guest';
  const isLocalGuest = principal.type === 'local_guest';
  const isUser = principal.type === 'user';
  const isOnSettings = Boolean(activeSettingsTab);
  const hasTabCollections = Boolean(tabCollections && tabCollections.length > 0);
  const isActiveCollectionInTabs = Boolean(
    !isOnSettings &&
      activeCollectionId &&
      tabCollections?.some((col) => col.id === activeCollectionId)
  );

  const desktopGridClass = isLocalGuest
    ? 'xl:grid xl:grid-cols-[1fr_minmax(0,auto)_1fr]'
    : 'lg:grid lg:grid-cols-[1fr_minmax(0,auto)_1fr]';
  const leftGridClass = isLocalGuest
    ? 'xl:col-start-1 xl:justify-self-start xl:max-w-full'
    : 'lg:col-start-1 lg:justify-self-start lg:max-w-full';
  const centerGridClass = isLocalGuest
    ? 'xl:flex-initial xl:col-start-2 xl:justify-self-center'
    : 'lg:flex-initial lg:col-start-2 lg:justify-self-center';
  const rightGridClass = isLocalGuest
    ? 'xl:col-start-3 xl:justify-self-end'
    : 'lg:col-start-3 lg:justify-self-end';

  return (
    <header className="sticky top-0 z-30 bg-[#FAF9F6]/90 backdrop-blur-md border-b border-stone-200/80">
      <div
        className={`max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between ${desktopGridClass} gap-3`}
      >
        {/* Left: Brand & Breadcrumb */}
        <div className={`flex items-center gap-2 sm:gap-3 min-w-0 ${leftGridClass}`}>
          <button
            type="button"
            onClick={onGoHome}
            className="flex items-center gap-2.5 group cursor-pointer shrink-0"
          >
            <div className="w-9 h-9 rounded-xl bg-stone-900 text-amber-300 flex items-center justify-center shadow-sm group-hover:bg-stone-800 transition-colors">
              <Layers className="w-5 h-5" />
            </div>
            <span className="font-editorial text-2xl font-semibold tracking-tight text-stone-900 hidden sm:inline">
              Home Collection
            </span>
          </button>

          {activeSettingsTab ? (
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="h-5 w-px bg-stone-200 shrink-0" aria-hidden="true" />
              <span className="text-xs sm:text-sm font-semibold text-stone-900 truncate">
                {SETTINGS_TAB_META[activeSettingsTab].title}
              </span>
            </div>
          ) : (
            activeCollectionName &&
            !isActiveCollectionInTabs && (
              <div className="hidden md:flex items-center gap-1.5 min-w-0 text-sm text-stone-500">
                <ChevronRight className="w-4 h-4 shrink-0 text-stone-400" />
                <span className="font-semibold text-stone-900 truncate max-w-[180px] sm:max-w-[240px]">
                  {activeCollectionName}
                </span>
              </div>
            )
          )}
        </div>

        {/* Center: Desktop Quick-Switch Collection Tabs */}
        {hasTabCollections && tabCollections && (
          <div
            className={`hidden md:flex flex-1 ${centerGridClass} min-w-0 max-w-full justify-center px-2`}
          >
            <nav
              aria-label="Collection quick-switch tabs"
              className="hidden md:flex items-center gap-1 p-1 rounded-2xl bg-stone-100/90 border border-stone-200/80 overflow-x-auto no-scrollbar max-w-full min-w-0"
            >
              {tabCollections.map((col) => {
                const isActive = !isOnSettings && activeCollectionId === col.id;
                return (
                  <button
                    key={col.id}
                    type="button"
                    onClick={() => onSelectCollection?.(col.id)}
                    aria-current={isActive ? 'page' : undefined}
                    title={`${col.name} (${col.itemCount})`}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer shrink-0 ${
                      isActive
                        ? 'bg-stone-900 text-white shadow-xs'
                        : 'text-stone-600 hover:text-stone-900 hover:bg-white/80'
                    }`}
                  >
                    <span className={isActive ? 'text-amber-300' : 'text-stone-500'}>
                      {renderCollectionIcon(col.icon, 'w-3.5 h-3.5 shrink-0')}
                    </span>
                    <span className="max-w-[140px] truncate">{col.name}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none ${
                        isActive
                          ? 'bg-white/15 text-amber-200'
                          : 'bg-stone-200/80 text-stone-600'
                      }`}
                    >
                      {col.itemCount}
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>
        )}

        {/* Right: Quick Add Item + User Settings Trigger (for registered users) or Guest Controls */}
        <div className={`flex items-center gap-1.5 sm:gap-2 shrink-0 ${rightGridClass}`}>
          {canAddItem && onAddItem && !isReadOnlyGuest && (
            <button
              type="button"
              onClick={onAddItem}
              aria-label="Add Item"
              title="Add Item"
              className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Add Item</span>
              <span className="sm:hidden">Add</span>
            </button>
          )}

          {isUser && (
            <button
              type="button"
              onClick={() => (isOnSettings ? onGoHome() : onOpenSettings?.('account'))}
              className={`inline-flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-xl border text-xs font-medium shadow-2xs transition-colors cursor-pointer ${
                isOnSettings
                  ? 'border-stone-300 bg-stone-100 text-stone-900'
                  : 'border-stone-200 bg-white hover:bg-stone-50 hover:border-stone-300 text-stone-800'
              }`}
              title={isOnSettings ? 'Back to Collections' : 'Open Settings'}
              aria-label={isOnSettings ? 'Back to Collections' : 'Open Settings'}
            >
              <span className="w-5 h-5 rounded-full bg-stone-900 text-white text-[10px] font-bold flex items-center justify-center uppercase shrink-0">
                {principal.displayName.slice(0, 1)}
              </span>
              <span className="max-w-[84px] sm:max-w-[160px] truncate font-semibold">
                {principal.displayName}
              </span>
              {principal.isAdmin && pendingUsersCount > 0 && (
                <span
                  className="px-1.5 py-0.5 text-[10px] rounded-full bg-amber-500 text-white font-bold"
                  title={`${pendingUsersCount} pending account approval(s)`}
                >
                  {pendingUsersCount}
                </span>
              )}
              <ChevronDown
                className={`w-3.5 h-3.5 text-stone-400 shrink-0 transition-transform ${
                  isOnSettings ? 'rotate-180' : ''
                }`}
              />
            </button>
          )}

          {isLocalGuest && (
            <>
              {onPromptSignUp && (
                <button
                  type="button"
                  onClick={onPromptSignUp}
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-semibold text-white bg-stone-900 hover:bg-stone-800 transition-colors cursor-pointer shrink-0"
                  title="Create an account to migrate your local collections"
                >
                  <UserPlus className="w-3.5 h-3.5 shrink-0" />
                  <span>Sign Up</span>
                </button>
              )}

              <div className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-xl border bg-amber-50 border-amber-200 text-amber-950 text-xs font-medium shrink-0">
                <HardDrive className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                <span className="max-w-[56px] sm:max-w-[96px] truncate font-semibold">
                  {principal.displayName}
                </span>
              </div>

              <button
                type="button"
                onClick={onLogout}
                className="p-2 rounded-xl text-stone-500 hover:text-stone-900 hover:bg-stone-200/60 transition-colors cursor-pointer"
                title="Back to Sign In"
                aria-label="Back to Sign In"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </>
          )}

          {isReadOnlyGuest && (
            <>
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border bg-sky-50 border-sky-200 text-sky-900 text-xs font-medium">
                <Eye className="w-3.5 h-3.5 text-sky-700" />
                <span className="max-w-[110px] truncate font-semibold">{principal.displayName}</span>
                <span className="text-[10px] uppercase tracking-wider font-bold text-sky-700 bg-sky-100 px-1.5 py-0.5 rounded">
                  Read-only
                </span>
              </div>

              <button
                type="button"
                onClick={onLogout}
                className="p-2 rounded-xl text-stone-500 hover:text-stone-900 hover:bg-stone-200/60 transition-colors cursor-pointer"
                title="Sign Out"
                aria-label="Sign Out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>
    </header>
  );
};
