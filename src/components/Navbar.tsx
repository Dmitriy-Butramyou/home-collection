import React from 'react';
import { BookOpen, User, Plus, Library, Shield, LogOut, Settings, Disc3, Dices } from 'lucide-react';
import { AuthUser } from '../types';

interface NavbarProps {
  currentTab: 'library' | 'dima' | 'masha' | 'vinyls' | 'games';
  onChangeTab: (tab: 'library' | 'dima' | 'masha' | 'vinyls' | 'games') => void;
  onOpenQuickAdd: () => void;
  onOpenBarcodeScan: () => void;
  onOpenAccessSettings: () => void;
  onLogout: () => void;
  currentUser: AuthUser | null;
  dimaReadingCount: number;
  mashaReadingCount: number;
  totalBooks: number;
  totalVinyls?: number;
  totalGames?: number;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentTab,
  onChangeTab,
  onOpenQuickAdd,
  onOpenBarcodeScan,
  onOpenAccessSettings,
  onLogout,
  currentUser,
  dimaReadingCount,
  mashaReadingCount,
  totalBooks,
  totalVinyls = 0,
  totalGames = 0,
}) => {
  const isGuest = currentUser?.role === 'guest';

  return (
    <>
      {/* Desktop & Tablet Top Header */}
      <header className="sticky top-0 z-40 w-full bg-stone-900/95 text-stone-100 backdrop-blur-md border-b border-stone-800 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          {/* Logo & App Name */}
          <div
            className="flex items-center gap-2.5 cursor-pointer select-none"
            onClick={() => onChangeTab('library')}
          >
            <div className="w-9 h-9 rounded-xl bg-amber-700 flex items-center justify-center text-white shadow-md">
              <Library className="w-5 h-5" />
            </div>
            <div>
              <span className="font-editorial text-xl font-bold tracking-tight text-white">
                Home Collection
              </span>
              {isGuest && (
                <span className="ml-2 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-stone-800 text-stone-300 border border-stone-700">
                  Guest
                </span>
              )}
            </div>
          </div>

          {/* Desktop Navigation Tabs */}
          <nav className="hidden md:flex items-center gap-1 bg-stone-800/80 p-1 rounded-xl border border-stone-700/60 text-xs font-semibold">
            <button
              type="button"
              id="desktop-nav-library"
              onClick={() => onChangeTab('library')}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-all cursor-pointer ${
                currentTab === 'library'
                  ? 'bg-amber-700 text-white shadow-xs'
                  : 'text-stone-300 hover:text-white hover:bg-stone-700/60'
              }`}
            >
              <BookOpen className="w-4 h-4" />
              <span>Books</span>
              {totalBooks > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-stone-900 text-amber-300 text-[10px] font-bold border border-amber-500/30">
                  {totalBooks}
                </span>
              )}
            </button>

            <button
              type="button"
              id="desktop-nav-vinyls"
              onClick={() => onChangeTab('vinyls')}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-all cursor-pointer ${
                currentTab === 'vinyls'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'text-stone-300 hover:text-white hover:bg-stone-700/60'
              }`}
            >
              <Disc3 className="w-4 h-4" />
              <span>Vinyls</span>
              {totalVinyls > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-stone-900 text-amber-300 text-[10px] font-bold border border-amber-500/30">
                  {totalVinyls}
                </span>
              )}
            </button>

            <button
              type="button"
              id="desktop-nav-games"
              onClick={() => onChangeTab('games')}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-all cursor-pointer ${
                currentTab === 'games'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'text-stone-300 hover:text-white hover:bg-stone-700/60'
              }`}
            >
              <Dices className="w-4 h-4" />
              <span>Games</span>
              {totalGames > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-stone-900 text-amber-300 text-[10px] font-bold border border-amber-500/30">
                  {totalGames}
                </span>
              )}
            </button>

            {/* Owner-Only Tabs: Dima & Masha */}
            {!isGuest && (
              <>
                <button
                  type="button"
                  id="desktop-nav-dima"
                  onClick={() => onChangeTab('dima')}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-all cursor-pointer ${
                    currentTab === 'dima'
                      ? 'bg-amber-800 text-white shadow-xs'
                      : 'text-stone-300 hover:text-white hover:bg-stone-700/60'
                  }`}
                >
                  <div className="w-5 h-5 rounded-full bg-amber-600 text-[10px] font-bold flex items-center justify-center">
                    D
                  </div>
                  <span>Dima</span>
                  {dimaReadingCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-amber-500 text-black text-[10px] font-bold">
                      {dimaReadingCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  id="desktop-nav-masha"
                  onClick={() => onChangeTab('masha')}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-lg transition-all cursor-pointer ${
                    currentTab === 'masha'
                      ? 'bg-rose-700 text-white shadow-xs'
                      : 'text-stone-300 hover:text-white hover:bg-stone-700/60'
                  }`}
                >
                  <div className="w-5 h-5 rounded-full bg-rose-600 text-[10px] font-bold flex items-center justify-center">
                    M
                  </div>
                  <span>Masha</span>
                  {mashaReadingCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-rose-400 text-black text-[10px] font-bold">
                      {mashaReadingCount}
                    </span>
                  )}
                </button>
              </>
            )}
          </nav>

          {/* Desktop Actions */}
          <div className="flex items-center gap-2">
            {/* Quick Add: Owner Only */}
            {!isGuest && (
              <button
                type="button"
                id="desktop-btn-quick-add"
                onClick={onOpenQuickAdd}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-amber-700 hover:bg-amber-600 text-white shadow-sm transition-transform active:scale-95 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Quick Add</span>
              </button>
            )}

            {/* In Guest Mode: Logout Button replaces Settings */}
            {isGuest ? (
              <button
                type="button"
                id="btn-desktop-logout"
                onClick={onLogout}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-stone-800/90 hover:bg-stone-700 text-stone-200 hover:text-white border border-stone-700/80 transition-colors cursor-pointer text-xs font-bold shadow-xs active:scale-95"
                title="Log out and return to the login screen"
              >
                <LogOut className="w-4 h-4 text-rose-400" />
                <span>Logout</span>
              </button>
            ) : (
              /* In Owner Mode: Settings Button */
              <button
                type="button"
                id="btn-desktop-access-control"
                onClick={onOpenAccessSettings}
                className="flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-xl bg-stone-800/90 hover:bg-stone-700 border border-stone-700/80 transition-colors cursor-pointer text-xs"
                title="Library Settings, Export CSV & Access Control"
              >
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white ${
                    currentUser?.id === 'dima'
                      ? 'bg-amber-700'
                      : currentUser?.id === 'masha'
                      ? 'bg-rose-600'
                      : 'bg-stone-600'
                  }`}
                >
                  {currentUser?.name.charAt(0) || <User className="w-3.5 h-3.5" />}
                </div>
                <span className="font-semibold text-stone-200 hidden lg:inline">
                  Settings
                </span>
                <Settings className="w-3.5 h-3.5 text-amber-400" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile-First Bottom Navigation Bar */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-stone-900/95 backdrop-blur-lg border-t border-stone-800 px-2 py-1.5 shadow-2xl safe-area-bottom">
        <div className="flex items-center justify-around max-w-md mx-auto">
          {/* Books Tab */}
          <button
            type="button"
            id="mobile-nav-library"
            onClick={() => onChangeTab('library')}
            className={`flex flex-col items-center gap-0.5 py-1 px-2 rounded-xl transition-all ${
              currentTab === 'library'
                ? 'text-amber-400 font-bold'
                : 'text-stone-400 hover:text-stone-200 font-medium'
            }`}
          >
            <BookOpen className="w-5 h-5" />
            <span className="text-[10px] tracking-tight">Books</span>
          </button>

          {/* Vinyls Tab */}
          <button
            type="button"
            id="mobile-nav-vinyls"
            onClick={() => onChangeTab('vinyls')}
            className={`flex flex-col items-center gap-0.5 py-1 px-2 rounded-xl transition-all ${
              currentTab === 'vinyls'
                ? 'text-amber-400 font-bold'
                : 'text-stone-400 hover:text-stone-200 font-medium'
            }`}
          >
            <Disc3 className="w-5 h-5 " />
            <span className="text-[10px] tracking-tight">Vinyls</span>
          </button>

          {/* Games Tab */}
          <button
            type="button"
            id="mobile-nav-games"
            onClick={() => onChangeTab('games')}
            className={`flex flex-col items-center gap-0.5 py-1 px-2 rounded-xl transition-all ${
              currentTab === 'games'
                ? 'text-amber-400 font-bold'
                : 'text-stone-400 hover:text-stone-200 font-medium'
            }`}
          >
            <Dices className="w-5 h-5" />
            <span className="text-[10px] tracking-tight">Games</span>
          </button>

          {/* Floating Action Quick Add in Center (Owner Only) */}
          {!isGuest && (
            <button
              type="button"
              id="mobile-nav-quick-add"
              onClick={onOpenQuickAdd}
              className="w-11 h-11 -mt-4 rounded-full bg-amber-600 text-white flex items-center justify-center shadow-lg active:scale-95 transition-transform ring-4 ring-stone-900 cursor-pointer"
              title="Quick Add"
            >
              <Plus className="w-6 h-6" />
            </button>
          )}

          {/* Dima Dashboard Tab (Owner Only) */}
          {!isGuest && (
            <button
              type="button"
              id="mobile-nav-dima"
              onClick={() => onChangeTab('dima')}
              className={`relative flex flex-col items-center gap-0.5 py-1 px-2 rounded-xl transition-all ${
                currentTab === 'dima'
                  ? 'text-amber-400 font-bold'
                  : 'text-stone-400 hover:text-stone-200 font-medium'
              }`}
            >
              <div className="relative">
                <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                  currentTab === 'dima' ? 'bg-amber-500 text-black' : 'bg-stone-700 text-stone-200'
                }`}>
                  D
                </div>
                {dimaReadingCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-amber-400 border border-stone-900" />
                )}
              </div>
              <span className="text-[10px] tracking-tight">Dima</span>
            </button>
          )}

          {/* Masha Dashboard Tab (Owner Only) */}
          {!isGuest && (
            <button
              type="button"
              id="mobile-nav-masha"
              onClick={() => onChangeTab('masha')}
              className={`relative flex flex-col items-center gap-0.5 py-1 px-2 rounded-xl transition-all ${
                currentTab === 'masha'
                  ? 'text-rose-400 font-bold'
                  : 'text-stone-400 hover:text-stone-200 font-medium'
              }`}
            >
              <div className="relative">
                <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                  currentTab === 'masha' ? 'bg-rose-500 text-black' : 'bg-stone-700 text-stone-200'
                }`}>
                  M
                </div>
                {mashaReadingCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-rose-400 border border-stone-900" />
                )}
              </div>
              <span className="text-[10px] tracking-tight">Masha</span>
            </button>
          )}

          {/* Logout (Guest Mode) or Settings (Owner Mode) */}
          {isGuest ? (
            <button
              type="button"
              id="mobile-nav-logout"
              onClick={onLogout}
              className="flex flex-col items-center gap-0.5 py-1 px-2 rounded-xl text-stone-400 hover:text-rose-300 transition-all cursor-pointer"
              title="Logout"
            >
              <LogOut className="w-5 h-5 text-rose-400" />
              <span className="text-[10px] tracking-tight">Logout</span>
            </button>
          ) : (
            <button
              type="button"
              id="mobile-nav-access-settings"
              onClick={onOpenAccessSettings}
              className="flex flex-col items-center gap-0.5 py-1 px-2.5 rounded-xl text-stone-400 hover:text-stone-200 transition-all cursor-pointer"
              title="Library Settings & Export CSV"
            >
              <Settings className="w-5 h-5 text-amber-400" />
              <span className="text-[10px] tracking-tight">Settings</span>
            </button>
          )}
        </div>
      </div>
    </>
  );
};
