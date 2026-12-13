import React from 'react';
import { ChevronRight, Eye, Layers, LogOut, Shield, Users } from 'lucide-react';
import type { AuthPrincipal } from '../types';

interface NavbarProps {
  principal: AuthPrincipal;
  activeCollectionName?: string | null;
  familyCount: number;
  onGoHome: () => void;
  onOpenFamilies: () => void;
  onOpenGuests: () => void;
  onLogout: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  principal,
  activeCollectionName,
  familyCount,
  onGoHome,
  onOpenFamilies,
  onOpenGuests,
  onLogout,
}) => {
  const isGuest = principal.type === 'guest';

  return (
    <header className="sticky top-0 z-30 bg-[#FAF9F6]/90 backdrop-blur-md border-b border-stone-200/80">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        {/* Left: Brand & Breadcrumb */}
        <div className="flex items-center gap-2 min-w-0">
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

          {activeCollectionName && (
            <div className="flex items-center gap-1.5 min-w-0 text-sm text-stone-500">
              <ChevronRight className="w-4 h-4 shrink-0 text-stone-400" />
              <span className="font-semibold text-stone-900 truncate max-w-[160px] sm:max-w-[260px]">
                {activeCollectionName}
              </span>
            </div>
          )}
        </div>

        {/* Right: Actions & User Badge */}
        <div className="flex items-center gap-2 shrink-0">
          {!isGuest && (
            <>
              <button
                type="button"
                onClick={onOpenFamilies}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-stone-700 bg-white border border-stone-200 hover:bg-stone-50 hover:border-stone-300 transition-colors cursor-pointer"
                title="Manage Families & Invites"
              >
                <Users className="w-4 h-4 text-amber-700" />
                <span className="hidden md:inline">Family</span>
                {familyCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-amber-100 text-amber-900 font-bold">
                    {familyCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={onOpenGuests}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-stone-700 bg-white border border-stone-200 hover:bg-stone-50 hover:border-stone-300 transition-colors cursor-pointer"
                title="Manage Read-Only Guest Accounts"
              >
                <Shield className="w-4 h-4 text-sky-700" />
                <span className="hidden md:inline">Guests</span>
              </button>
            </>
          )}

          {/* Profile Pill */}
          <div
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-medium ${
              isGuest
                ? 'bg-sky-50 border-sky-200 text-sky-900'
                : 'bg-stone-100 border-stone-200 text-stone-800'
            }`}
          >
            {isGuest ? (
              <Eye className="w-3.5 h-3.5 text-sky-700" />
            ) : (
              <span className="w-5 h-5 rounded-full bg-stone-900 text-white text-[10px] font-bold flex items-center justify-center uppercase">
                {principal.displayName.slice(0, 1)}
              </span>
            )}
            <span className="max-w-[110px] truncate font-semibold">{principal.displayName}</span>
            {isGuest && (
              <span className="text-[10px] uppercase tracking-wider font-bold text-sky-700 bg-sky-100 px-1.5 py-0.5 rounded">
                Read-only
              </span>
            )}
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
        </div>
      </div>
    </header>
  );
};
