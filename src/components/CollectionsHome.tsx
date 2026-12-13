import React from 'react';
import {
  CheckCircle2,
  Eye,
  FolderPlus,
  HardDrive,
  Layers,
  Lock,
  Plus,
  SlidersHorizontal,
  UserPlus,
  Users,
} from 'lucide-react';
import { getAccentStyle, renderCollectionIcon } from '../lib/collectionUi';
import type { AuthPrincipal, CollectionSummary } from '../types';

interface CollectionsHomeProps {
  principal: AuthPrincipal;
  collections: CollectionSummary[];
  loading: boolean;
  onSelectCollection: (id: string) => void;
  onCreateCollection: () => void;
  onOpenFamilies: () => void;
  onPromptSignUp?: () => void;
}

const CollectionTile: React.FC<{
  collection: CollectionSummary;
  onClick: () => void;
}> = ({ collection, onClick }) => {
  const accent = getAccentStyle(collection.accentColor);

  return (
    <button
      type="button"
      onClick={onClick}
      className="group text-left bg-white border border-stone-200/90 hover:border-stone-300 rounded-2xl p-5 shadow-sm hover:shadow-md transition-all flex flex-col justify-between gap-4 cursor-pointer"
    >
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center ${accent.iconBg} ${accent.iconText} group-hover:scale-105 transition-transform`}
          >
            {renderCollectionIcon(collection.icon, 'w-5 h-5')}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {collection.familyName ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                <Users className="w-3 h-3" />
                {collection.familyName}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-stone-100 text-stone-600 border border-stone-200">
                <Lock className="w-3 h-3" />
                Personal
              </span>
            )}
          </div>
        </div>

        <div>
          <h3 className="font-editorial text-2xl font-semibold text-stone-900 group-hover:text-stone-700 leading-tight">
            {collection.name}
          </h3>
          {collection.description ? (
            <p className="text-xs text-stone-500 mt-1 line-clamp-2">{collection.description}</p>
          ) : (
            <p className="text-xs text-stone-400 italic mt-1">No description</p>
          )}
        </div>
      </div>

      <div className="pt-3 border-t border-stone-100 flex items-center justify-between text-xs text-stone-500">
        <div className="flex items-center gap-3">
          <span className="font-semibold text-stone-800">
            {collection.itemCount} {collection.itemCount === 1 ? 'item' : 'items'}
          </span>
          <span className="inline-flex items-center gap-1">
            <SlidersHorizontal className="w-3 h-3" />
            {collection.fieldCount} fields
          </span>
        </div>

        {collection.statusTrackingEnabled && (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-2 py-0.5 rounded-full">
            <CheckCircle2 className="w-3 h-3" />
            {collection.statusTrackerName || 'Tracked'}
          </span>
        )}
      </div>
    </button>
  );
};

export const CollectionsHome: React.FC<CollectionsHomeProps> = ({
  principal,
  collections,
  loading,
  onSelectCollection,
  onCreateCollection,
  onOpenFamilies,
  onPromptSignUp,
}) => {
  const isReadOnlyGuest = principal.type === 'guest';
  const isLocalGuest = principal.type === 'local_guest';
  const isUser = principal.type === 'user';
  const familyCollections = collections.filter((c) => Boolean(c.familyId));
  const personalCollections = collections.filter((c) => !c.familyId);

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      {/* Local Guest Banner */}
      {isLocalGuest && (
        <div className="bg-amber-50/90 border border-amber-200/90 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <HardDrive className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-950 space-y-0.5">
              <p className="font-semibold text-sm">Guest Mode — Stored Only in This Browser</p>
              <p className="text-amber-800/90">
                Nothing is saved to the server. Create an account anytime to automatically migrate these collections to the database.
              </p>
            </div>
          </div>
          {onPromptSignUp && (
            <button
              type="button"
              onClick={onPromptSignUp}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold shrink-0 transition-colors cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Create Account &amp; Sync
            </button>
          )}
        </div>
      )}

      {/* Hero Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-amber-800/80 mb-1">
            {isReadOnlyGuest
              ? 'Guest Library View'
              : isLocalGuest
                ? 'Local Browser Workspace'
                : `Welcome back, ${principal.displayName}`}
          </p>
          <h1 className="font-editorial text-4xl sm:text-5xl font-semibold text-stone-900 tracking-tight">
            {isReadOnlyGuest ? 'Shared With You' : 'Your Collections'}
          </h1>
          <p className="text-sm text-stone-500 mt-1.5 max-w-xl">
            {isReadOnlyGuest
              ? 'Browse the collections granted to your guest account. Private fields and member statuses are hidden.'
              : isLocalGuest
                ? 'Try building custom collections for books, vinyl records, board games, or anything else—stored privately in your browser.'
                : 'Organize books, vinyl records, board games, or anything else—individually or shared across your family.'}
          </p>
        </div>

        {!isReadOnlyGuest && (
          <div className="flex items-center gap-2.5 shrink-0">
            {isUser && (
              <button
                type="button"
                onClick={onOpenFamilies}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-stone-200 hover:border-stone-300 text-stone-800 text-sm font-semibold transition-colors cursor-pointer"
              >
                <Users className="w-4 h-4 text-amber-700" />
                Family &amp; Invites
              </button>
            )}
            <button
              type="button"
              onClick={onCreateCollection}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              New Collection
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-44 rounded-2xl bg-white border border-stone-200/80 p-5 animate-pulse space-y-4"
            >
              <div className="w-11 h-11 rounded-xl bg-stone-100" />
              <div className="h-5 w-2/3 bg-stone-100 rounded" />
              <div className="h-3 w-full bg-stone-100 rounded" />
            </div>
          ))}
        </div>
      ) : collections.length === 0 ? (
        <div className="bg-white border border-dashed border-stone-300 rounded-3xl p-10 sm:p-14 text-center max-w-2xl mx-auto space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center">
            {isReadOnlyGuest ? <Eye className="w-7 h-7" /> : <FolderPlus className="w-7 h-7" />}
          </div>
          <h2 className="font-editorial text-3xl font-semibold text-stone-900">
            {isReadOnlyGuest ? 'No collections shared yet' : 'Create your first collection'}
          </h2>
          <p className="text-sm text-stone-500 max-w-md mx-auto">
            {isReadOnlyGuest
              ? 'Ask the collection owner to grant your guest account access to one or more collections.'
              : 'Pick from a starter preset like Books, Vinyl Records, or Board Games, or design a completely custom schema from scratch.'}
          </p>
          {!isReadOnlyGuest && (
            <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={onCreateCollection}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-semibold cursor-pointer transition-colors"
              >
                <Plus className="w-4 h-4" />
                New Collection
              </button>
              {isUser && (
                <button
                  type="button"
                  onClick={onOpenFamilies}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-sm font-semibold cursor-pointer transition-colors"
                >
                  <Users className="w-4 h-4" />
                  Join a Family
                </button>
              )}
            </div>
          )}
        </div>
      ) : isReadOnlyGuest ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {collections.map((col) => (
            <CollectionTile
              key={col.id}
              collection={col}
              onClick={() => onSelectCollection(col.id)}
            />
          ))}
        </div>
      ) : (
        <div className="space-y-10">
          {familyCollections.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center gap-2 text-stone-800">
                <Users className="w-4 h-4 text-amber-700" />
                <h2 className="text-sm font-bold uppercase tracking-wider">
                  Family Shared Collections
                </h2>
                <span className="text-xs text-stone-400 font-medium">
                  ({familyCollections.length})
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {familyCollections.map((col) => (
                  <CollectionTile
                    key={col.id}
                    collection={col}
                    onClick={() => onSelectCollection(col.id)}
                  />
                ))}
              </div>
            </section>
          )}

          {personalCollections.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center gap-2 text-stone-800">
                <Layers className="w-4 h-4 text-stone-600" />
                <h2 className="text-sm font-bold uppercase tracking-wider">
                  My Personal Collections
                </h2>
                <span className="text-xs text-stone-400 font-medium">
                  ({personalCollections.length})
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {personalCollections.map((col) => (
                  <CollectionTile
                    key={col.id}
                    collection={col}
                    onClick={() => onSelectCollection(col.id)}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </main>
  );
};
