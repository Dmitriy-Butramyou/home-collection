import React, { useState, useMemo } from 'react';
import { Vinyl, VinylSortOption } from '../types';
import { VinylCard } from './VinylCard';
import {
  Search,
  ArrowUpDown,
  Plus,
  Disc3,
  FileSpreadsheet,
  Coins,
  Sparkles,
  Layers,
  X,
  Loader2,
  Eye,
  EyeOff,
} from 'lucide-react';

interface VinylGalleryProps {
  vinyls: Vinyl[];
  isLoading: boolean;
  onSelectVinyl: (vinyl: Vinyl) => void;
  onOpenAddModal: () => void;
  authToken: string;
  showPrices?: boolean;
  onToggleShowPrices?: () => void;
  isGuest?: boolean;
}

export const VinylGallery: React.FC<VinylGalleryProps> = ({
  vinyls,
  isLoading,
  onSelectVinyl,
  onOpenAddModal,
  authToken,
  showPrices: showPricesProp,
  onToggleShowPrices: onToggleShowPricesProp,
  isGuest = false,
}) => {
  const [internalShowPrices, setInternalShowPrices] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('home_library_show_vinyl_prices');
      return saved !== null ? JSON.parse(saved) : false;
    } catch {
      return false;
    }
  });

  const showPrices = showPricesProp !== undefined ? showPricesProp : internalShowPrices;
  const handleTogglePrices = () => {
    if (onToggleShowPricesProp) {
      onToggleShowPricesProp();
    } else {
      setInternalShowPrices((prev) => {
        const next = !prev;
        try {
          localStorage.setItem('home_library_show_vinyl_prices', JSON.stringify(next));
        } catch {}
        return next;
      });
    }
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<VinylSortOption>('artist_asc');
  const [isExporting, setIsExporting] = useState(false);

  // Financial Stats Calculation
  const stats = useMemo(() => {
    const totalCount = vinyls.length;
    const totalInvestment = vinyls.reduce((sum, v) => sum + (Number(v.price) || 0), 0);
    const pricedItems = vinyls.filter((v) => v.price !== null && v.price !== undefined);
    const pricedCount = pricedItems.length;
    const avgPrice = pricedCount > 0 ? totalInvestment / pricedCount : 0;

    return {
      totalCount,
      totalInvestment,
      pricedCount,
      avgPrice,
    };
  }, [vinyls]);

  // Search & Sorting Filter
  const filteredVinyls = useMemo(() => {
    let result = vinyls.filter((v) => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      const matchArtist = v.artist.toLowerCase().includes(q);
      const matchTitle = v.title.toLowerCase().includes(q);
      return matchArtist || matchTitle;
    });

    result.sort((a, b) => {
      if (sortBy === 'artist_asc') {
        const cmp = a.artist.localeCompare(b.artist, 'ru', { sensitivity: 'base' });
        if (cmp !== 0) return cmp;
        return a.title.localeCompare(b.title, 'ru', { sensitivity: 'base' });
      }
      if (sortBy === 'artist_desc') {
        const cmp = b.artist.localeCompare(a.artist, 'ru', { sensitivity: 'base' });
        if (cmp !== 0) return cmp;
        return b.title.localeCompare(a.title, 'ru', { sensitivity: 'base' });
      }
      if (sortBy === 'title_asc') {
        return a.title.localeCompare(b.title, 'ru', { sensitivity: 'base' });
      }
      if (sortBy === 'price_desc') {
        const pA = a.price !== null && a.price !== undefined ? Number(a.price) : -1;
        const pB = b.price !== null && b.price !== undefined ? Number(b.price) : -1;
        return pB - pA;
      }
      if (sortBy === 'price_asc') {
        const pA = a.price !== null && a.price !== undefined ? Number(a.price) : 999999;
        const pB = b.price !== null && b.price !== undefined ? Number(b.price) : 999999;
        return pA - pB;
      }
      if (sortBy === 'recent') {
        return (b.dateAdded || b.createdAt || '').localeCompare(a.dateAdded || a.createdAt || '');
      }
      return 0;
    });

    return result;
  }, [vinyls, searchQuery, sortBy]);

  // Handle Export CSV directly from server
  const handleExportCsv = async () => {
    setIsExporting(true);
    try {
      const res = await fetch('/api/vinyls/export-csv', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const blob = await res.blob();
        const today = new Date().toISOString().split('T')[0];
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `vinyl_collection_${today}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
    } catch (err) {
      console.error('Failed to export vinyls CSV:', err);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-6 pb-20">
      {/* 1. Header Stats: Collection Value & Total Investment Summary */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-stone-900 via-stone-900 to-amber-950/80 text-white p-6 sm:p-8 shadow-xl border border-stone-800">
        {/* Background stylized vinyl disc graphic */}
        <div className="absolute -right-16 -top-16 w-64 h-64 rounded-full border-8 border-stone-800/40 pointer-events-none opacity-40 flex items-center justify-center">
          <div className="w-48 h-48 rounded-full border-4 border-stone-700/30 flex items-center justify-center">
            <div className="w-24 h-24 rounded-full bg-amber-800/30" />
          </div>
        </div>

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <h1 className="font-editorial text-3xl sm:text-4xl font-black tracking-tight text-white">
              Vinyl Records
            </h1>
            <p className="text-sm text-stone-300 max-w-xl">
              Track physical vinyl pressings, album artwork in the shared family collection.
            </p>
          </div>

          {/* Quick Actions in Banner (Owner Only) */}
          {!isGuest && (
            <div className="flex items-center gap-2.5 flex-wrap">
              {/* Show / Hide Prices Toggle */}
              <button
                type="button"
                id="btn-toggle-vinyl-prices"
                onClick={handleTogglePrices}
                className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold border transition-colors shadow-sm cursor-pointer ${
                  showPrices
                    ? 'bg-amber-500/20 text-amber-200 border-amber-500/40 hover:bg-amber-500/30'
                    : 'bg-stone-800/90 text-stone-300 border-stone-700 hover:bg-stone-750 hover:text-white'
                }`}
                title={showPrices ? 'Hide prices across vinyls and stats' : 'Show prices across vinyls and stats'}
              >
                {showPrices ? (
                  <>
                    <EyeOff className="w-4 h-4 text-amber-300" />
                    <span>Hide Prices</span>
                  </>
                ) : (
                  <>
                    <Eye className="w-4 h-4 text-stone-400" />
                    <span>Show Prices</span>
                  </>
                )}
              </button>

              <button
                type="button"
                id="btn-export-vinyls-csv"
                onClick={handleExportCsv}
                disabled={isExporting}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-stone-800/90 hover:bg-stone-750 text-stone-200 text-xs font-bold border border-stone-700 transition-colors shadow-sm cursor-pointer disabled:opacity-50"
                title="Export complete vinyl inventory to CSV"
              >
                {isExporting ? (
                  <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                ) : (
                  <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                )}
                <span>Export CSV</span>
              </button>

              <button
                type="button"
                id="btn-add-vinyl-record"
                onClick={onOpenAddModal}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold shadow-lg transition-transform active:scale-95 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Record</span>
              </button>
            </div>
          )}
        </div>

        {/* Metric Summary Cards: Total Spent & Cost hidden for Guests (Masking rule) */}
        {isGuest ? (
          <div className="grid grid-cols-1 gap-3.5 mt-6 pt-6 border-t border-stone-800/80">
            {/* Collection Size Only */}
            <div className="p-4 rounded-2xl bg-stone-950/60 backdrop-blur-md border border-stone-800/70">
              <div className="flex items-center justify-between text-xs font-semibold text-stone-400 uppercase tracking-wider mb-1">
                <span>Collection Size</span>
                <Layers className="w-4 h-4 text-amber-500" />
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                {stats.totalCount} <span className="text-sm font-normal text-stone-400">Records</span>
              </div>
              <p className="text-[11px] text-stone-400 mt-1">
                Total physical vinyl pressings in collection
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 mt-6 pt-6 border-t border-stone-800/80">
            {/* Total Investment */}
            <div className="p-4 rounded-2xl bg-stone-950/60 backdrop-blur-md border border-stone-800/70">
              <div className="flex items-center justify-between text-xs font-semibold text-amber-400/90 uppercase tracking-wider mb-1">
                <span>Total Investment</span>
                <Coins className="w-4 h-4 text-amber-400" />
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                {showPrices
                  ? `€${stats.totalInvestment.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                  : '****'}
              </div>
              <p className="text-[11px] text-stone-400 mt-1">
                {showPrices
                  ? `Total spent across ${stats.pricedCount} priced records`
                  : `${stats.pricedCount} priced records (prices hidden)`}
              </p>
            </div>

            {/* Collection Size */}
            <div className="p-4 rounded-2xl bg-stone-950/60 backdrop-blur-md border border-stone-800/70">
              <div className="flex items-center justify-between text-xs font-semibold text-stone-400 uppercase tracking-wider mb-1">
                <span>Collection Size</span>
                <Layers className="w-4 h-4 text-amber-500" />
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                {stats.totalCount} <span className="text-sm font-normal text-stone-400">Records</span>
              </div>
              <p className="text-[11px] text-stone-400 mt-1">
                {stats.pricedCount < stats.totalCount
                  ? `${stats.totalCount - stats.pricedCount} records without price`
                  : '100% pricing tracked'}
              </p>
            </div>

            {/* Average Cost */}
            <div className="p-4 rounded-2xl bg-stone-950/60 backdrop-blur-md border border-stone-800/70">
              <div className="flex items-center justify-between text-xs font-semibold text-stone-400 uppercase tracking-wider mb-1">
                <span>Avg Record Cost</span>
                <Sparkles className="w-4 h-4 text-amber-400" />
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                {showPrices ? `€${stats.avgPrice.toFixed(2)}` : '****'}
              </div>
              <p className="text-[11px] text-stone-400 mt-1">
                {showPrices ? 'Average spent per vinyl purchase' : 'Average cost hidden'}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* 2. Search, Filter, Sort Controls */}
      <div className="bg-white dark:bg-stone-900 rounded-2xl p-4 shadow-sm border border-stone-200 dark:border-stone-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {/* Search Bar */}
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400" />
          <input
            type="text"
            id="vinyl-search-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by artist or album title..."
            className="w-full pl-10 pr-9 py-2.5 text-sm bg-stone-50 dark:bg-stone-800/80 border border-stone-200 dark:border-stone-700 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none text-stone-900 dark:text-stone-100 placeholder:text-stone-400"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Sort Dropdown */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-500 dark:text-stone-400">
            <ArrowUpDown className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sort:</span>
          </div>

          <select
            id="vinyl-sort-select"
            value={isGuest && (sortBy === 'price_desc' || sortBy === 'price_asc') ? 'artist_asc' : sortBy}
            onChange={(e) => setSortBy(e.target.value as VinylSortOption)}
            className="px-3 py-2 text-xs font-bold rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-800 dark:text-stone-200 focus:ring-2 focus:ring-amber-500 outline-none cursor-pointer"
          >
            <option value="artist_asc">Artist (A → Z)</option>
            <option value="artist_desc">Artist (Z → A)</option>
            <option value="title_asc">Album Title (A → Z)</option>
            {/* Price sort options hidden for Guests */}
            {!isGuest && (
              <>
                <option value="price_desc">Price: High → Low</option>
                <option value="price_asc">Price: Low → High</option>
              </>
            )}
            <option value="recent">Recently Added</option>
          </select>

          {/* Total Matching Pill */}
          <span className="text-xs font-semibold px-2.5 py-1.5 rounded-xl bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-400">
            {filteredVinyls.length}
          </span>
        </div>
      </div>

      {/* 3. Loading State */}
      {isLoading && vinyls.length === 0 && (
        <div className="py-20 flex flex-col items-center justify-center text-stone-500">
          <Loader2 className="w-8 h-8 text-amber-600 animate-spin mb-3" />
          <p className="text-sm font-semibold">Loading vinyl collection from database...</p>
        </div>
      )}

      {/* 4. Empty Results State */}
      {!isLoading && filteredVinyls.length === 0 && (
        <div className="py-20 px-4 text-center rounded-3xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 shadow-sm flex flex-col items-center justify-center">
          <div className="w-16 h-16 rounded-3xl bg-stone-100 dark:bg-stone-800 flex items-center justify-center text-stone-400 mb-4">
            <Disc3 className="w-8 h-8 text-stone-400" />
          </div>
          <h3 className="font-editorial text-lg font-bold text-stone-900 dark:text-white">
            {searchQuery ? 'No matching vinyl records found' : 'Your Vinyl Collection is Empty'}
          </h3>
          <p className="text-xs text-stone-500 max-w-sm mt-1 mb-5">
            {searchQuery
              ? `No albums match "${searchQuery}". Check the spelling or search by artist.`
              : 'Physical vinyl records cataloged here.'}
          </p>
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 text-xs font-bold text-stone-800 dark:text-stone-200 transition-colors cursor-pointer"
            >
              Clear Search
            </button>
          ) : !isGuest ? (
            <button
              type="button"
              onClick={onOpenAddModal}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-700 hover:bg-amber-600 text-white text-xs font-bold shadow-md transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add First Record</span>
            </button>
          ) : null}
        </div>
      )}

      {/* 5. Primary Display: Gallery / Tile View */}
      {filteredVinyls.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-6">
          {filteredVinyls.map((vinyl) => (
            <VinylCard
              key={vinyl.id}
              vinyl={vinyl}
              onClick={() => onSelectVinyl(vinyl)}
              showPrices={!isGuest && showPrices}
            />
          ))}
        </div>
      )}
    </div>
  );
};
