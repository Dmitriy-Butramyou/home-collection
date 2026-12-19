import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, AlertCircle, HardDrive, Loader2, Upload } from 'lucide-react';
import {
  apiRequest,
  ApiError,
  clearStoredToken,
  getStoredToken,
  setUnauthorizedHandler,
  storeToken,
} from './lib/api';
import {
  getLocalGuestCounts,
  hasLocalGuestData,
  isLocalGuestSessionActive,
  listLocalCollectionSummaries,
  LOCAL_GUEST_PRINCIPAL,
  matchesPendingMigration,
  setLocalGuestSessionActive,
} from './lib/localGuestStore';
import { migrateLocalGuestDataToAccount } from './lib/localGuestMigration';
import { sortCollectionsForTabs } from './lib/statusProgress';
import { invalidateWorkspaceCache } from './lib/workspaceCache';
import type {
  AuthPrincipal,
  BasicFamily,
  CollectionDetail,
  CollectionSummary,
  TabPreferenceInput,
} from './types';
import { AuthGate } from './components/AuthGate';
import { Navbar } from './components/Navbar';
import { MobileBottomNav } from './components/MobileBottomNav';
import { CollectionsHome } from './components/CollectionsHome';
import { CollectionWorkspace } from './components/CollectionWorkspace';
import { CollectionBuilderModal } from './components/CollectionBuilderModal';
import { SettingsPage, type SettingsTab } from './components/SettingsPage';

interface ToastState {
  id: number;
  message: string;
  tone: 'success' | 'error';
}

function readInviteCodeFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('invite')?.trim();
    return code || null;
  } catch {
    return null;
  }
}

function clearInviteParamFromUrl(): void {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('invite')) {
      url.searchParams.delete('invite');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    }
  } catch {
    // ignore
  }
}

export default function App() {
  const [bootstrapping, setBootstrapping] = useState(true);
  const [principal, setPrincipal] = useState<AuthPrincipal | null>(null);
  const [families, setFamilies] = useState<BasicFamily[]>([]);
  const [collections, setCollections] = useState<CollectionSummary[]>([]);
  const [loadingCollections, setLoadingCollections] = useState(false);
  const [pendingUsersCount, setPendingUsersCount] = useState(0);

  const [activeCollectionId, setActiveCollectionId] = useState<string | null>(null);
  const [addItemRequestNonce, setAddItemRequestNonce] = useState(0);
  const [workspaceRefreshTick, setWorkspaceRefreshTick] = useState(0);
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'register' | undefined>(
    undefined
  );

  // Optional import banner when an approved user signs in on a browser with untagged local guest collections
  const [offerLocalImport, setOfferLocalImport] = useState(false);
  const [migratingLocal, setMigratingLocal] = useState(false);

  // Modals
  const [builderTarget, setBuilderTarget] = useState<CollectionDetail | null | undefined>(
    undefined
  ); // undefined = closed, null = create, CollectionDetail = edit
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);

  // Deep-link invite code
  const [pendingInviteCode, setPendingInviteCode] = useState<string | null>(() =>
    readInviteCodeFromUrl()
  );

  // Toast feedback
  const [toast, setToast] = useState<ToastState | null>(null);

  const notify = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    const id = Date.now();
    setToast({ id, message, tone });
    setTimeout(() => {
      setToast((prev) => (prev && prev.id === id ? null : prev));
    }, 4200);
  }, []);

  const handleForcedLogout = useCallback(() => {
    invalidateWorkspaceCache();
    clearStoredToken();
    setLocalGuestSessionActive(false);
    setPrincipal(null);
    setFamilies([]);
    setCollections([]);
    setPendingUsersCount(0);
    setActiveCollectionId(null);
    setAddItemRequestNonce(0);
    setBuilderTarget(undefined);
    setSettingsTab(null);
    setOfferLocalImport(false);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(handleForcedLogout);
    return () => setUnauthorizedHandler(null);
  }, [handleForcedLogout]);

  const refreshProfileAndCollections = useCallback(async () => {
    if (isLocalGuestSessionActive()) {
      setPrincipal(LOCAL_GUEST_PRINCIPAL);
      setFamilies([]);
      setPendingUsersCount(0);
      setCollections(listLocalCollectionSummaries());
      return;
    }

    setLoadingCollections(true);
    try {
      const [meRes, colRes] = await Promise.all([
        apiRequest<{
          principal: AuthPrincipal;
          families: BasicFamily[];
          pendingUsersCount?: number;
        }>('/api/auth/me'),
        apiRequest<{ collections: CollectionSummary[] }>('/api/collections'),
      ]);
      setPrincipal(meRes.principal);
      setFamilies(meRes.families || []);
      setPendingUsersCount(meRes.pendingUsersCount ?? 0);
      setCollections(colRes.collections || []);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleForcedLogout();
      }
    } finally {
      setLoadingCollections(false);
    }
  }, [handleForcedLogout]);

  const runLocalGuestMigration = useCallback(
    async (userPrincipal: AuthPrincipal) => {
      setMigratingLocal(true);
      try {
        const result = await migrateLocalGuestDataToAccount(userPrincipal);
        if (result.migratedCollections > 0) {
          notify(
            `Migrated ${result.migratedCollections} ${
              result.migratedCollections === 1 ? 'collection' : 'collections'
            } (${result.migratedItems} ${result.migratedItems === 1 ? 'item' : 'items'}) to your account!`
          );
          setOfferLocalImport(false);
          setWorkspaceRefreshTick((t) => t + 1);
        }
        if (result.failedCollections > 0) {
          notify(
            `${result.failedCollections} local collection(s) could not be migrated and remain saved in this browser.`,
            'error'
          );
        }
      } finally {
        setMigratingLocal(false);
      }
    },
    [notify]
  );

  const consumePendingInviteIfPossible = useCallback(
    async (userPrincipal: AuthPrincipal, inviteCode: string | null) => {
      if (!inviteCode || userPrincipal.type !== 'user') return;
      try {
        const res = await apiRequest<{ family: { name: string }; alreadyMember: boolean }>(
          '/api/families/join',
          {
            method: 'POST',
            body: { code: inviteCode },
          }
        );
        notify(
          res.alreadyMember
            ? `Already a member of ${res.family.name}.`
            : `Joined family "${res.family.name}"!`
        );
      } catch (err) {
        notify(
          err instanceof ApiError ? err.message : 'Could not redeem invite code.',
          'error'
        );
      } finally {
        setPendingInviteCode(null);
        clearInviteParamFromUrl();
        await refreshProfileAndCollections();
      }
    },
    [notify, refreshProfileAndCollections]
  );

  // Initial session check on page load
  useEffect(() => {
    const init = async () => {
      const token = getStoredToken();
      if (token) {
        setLocalGuestSessionActive(false);
        try {
          const meRes = await apiRequest<{
            principal: AuthPrincipal;
            families: BasicFamily[];
            pendingUsersCount?: number;
          }>('/api/auth/me', { skipAuthRedirect: true });
          setPrincipal(meRes.principal);
          setFamilies(meRes.families || []);
          setPendingUsersCount(meRes.pendingUsersCount ?? 0);

          if (meRes.principal.type === 'user' && hasLocalGuestData()) {
            if (matchesPendingMigration(meRes.principal)) {
              await runLocalGuestMigration(meRes.principal);
            } else {
              setOfferLocalImport(true);
            }
          }

          const colRes = await apiRequest<{ collections: CollectionSummary[] }>('/api/collections');
          setCollections(colRes.collections || []);

          const inviteFromUrl = readInviteCodeFromUrl();
          if (inviteFromUrl && meRes.principal.type === 'user') {
            await consumePendingInviteIfPossible(meRes.principal, inviteFromUrl);
          }
        } catch {
          clearStoredToken();
        } finally {
          setBootstrapping(false);
        }
        return;
      }

      if (isLocalGuestSessionActive()) {
        setPrincipal(LOCAL_GUEST_PRINCIPAL);
        setFamilies([]);
        setCollections(listLocalCollectionSummaries());
      }
      setBootstrapping(false);
    };
    init();
  }, [consumePendingInviteIfPossible, runLocalGuestMigration]);

  const handleEnterLocalGuest = () => {
    invalidateWorkspaceCache();
    clearStoredToken();
    setLocalGuestSessionActive(true);
    setAuthInitialMode(undefined);
    setPrincipal(LOCAL_GUEST_PRINCIPAL);
    setFamilies([]);
    setPendingUsersCount(0);
    setActiveCollectionId(null);
    setCollections(listLocalCollectionSummaries());
  };

  const handleExitLocalGuest = (targetMode: 'login' | 'register' = 'login') => {
    invalidateWorkspaceCache();
    setLocalGuestSessionActive(false);
    setPrincipal(null);
    setFamilies([]);
    setCollections([]);
    setActiveCollectionId(null);
    setAddItemRequestNonce(0);
    setBuilderTarget(undefined);
    setAuthInitialMode(targetMode);
  };

  const handleAuthSuccess = async (
    token: string,
    nextPrincipal: AuthPrincipal,
    nextFamilies: BasicFamily[],
    rememberMe: boolean
  ) => {
    invalidateWorkspaceCache();
    setLocalGuestSessionActive(false);
    storeToken(token, rememberMe);
    setAuthInitialMode(undefined);
    setPrincipal(nextPrincipal);
    setFamilies(nextFamilies);

    if (nextPrincipal.type === 'user' && hasLocalGuestData()) {
      if (matchesPendingMigration(nextPrincipal)) {
        await runLocalGuestMigration(nextPrincipal);
      } else {
        setOfferLocalImport(true);
      }
    }

    if (pendingInviteCode && nextPrincipal.type === 'user') {
      await consumePendingInviteIfPossible(nextPrincipal, pendingInviteCode);
    } else {
      await refreshProfileAndCollections();
    }
  };

  const handleLogout = async () => {
    if (principal?.type === 'local_guest') {
      handleExitLocalGuest('login');
      return;
    }
    try {
      await apiRequest('/api/auth/logout', { method: 'POST', skipAuthRedirect: true });
    } catch {
      // ignore
    }
    handleForcedLogout();
  };

  const visibleTabCollections = useMemo(
    () => sortCollectionsForTabs(collections).filter((c) => c.showInTabs !== false),
    [collections]
  );

  const handleSelectCollection = useCallback((id: string) => {
    setSettingsTab(null);
    setAddItemRequestNonce(0);
    setActiveCollectionId(id);
  }, []);

  const handleGoHome = useCallback(() => {
    setSettingsTab(null);
    setAddItemRequestNonce(0);
    setActiveCollectionId(null);
    refreshProfileAndCollections();
  }, [refreshProfileAndCollections]);

  const handleOptimisticTabPreferences = useCallback((tabs: TabPreferenceInput[]) => {
    const prefMap = new Map(tabs.map((t) => [t.collectionId, t]));
    setCollections((prev) =>
      prev.map((col) => {
        const pref = prefMap.get(col.id);
        if (!pref) return col;
        return {
          ...col,
          showInTabs: pref.showInTabs,
          tabSortOrder: pref.sortOrder,
        };
      })
    );
  }, []);

  if (bootstrapping) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center text-stone-500 gap-2 text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-stone-700" />
        Loading Home Collection...
      </div>
    );
  }

  const toastPositionClass = principal
    ? 'fixed bottom-20 md:bottom-5 right-4 sm:right-5 z-50 max-w-sm'
    : 'fixed bottom-5 right-4 sm:right-5 z-50 max-w-sm';

  const toastElement = toast ? (
    <div className={toastPositionClass}>
      <div
        className={`flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-lg border text-xs font-semibold ${
          toast.tone === 'error'
            ? 'bg-rose-950 text-rose-50 border-rose-800'
            : 'bg-stone-900 text-stone-50 border-stone-800'
        }`}
      >
        {toast.tone === 'error' ? (
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
        ) : (
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
        )}
        <span>{toast.message}</span>
      </div>
    </div>
  ) : null;

  if (!principal) {
    return (
      <>
        <AuthGate
          pendingInviteCode={pendingInviteCode}
          initialRightMode={authInitialMode}
          onAuthSuccess={handleAuthSuccess}
          onEnterLocalGuest={handleEnterLocalGuest}
        />
        {toastElement}
      </>
    );
  }

  const activeCollectionSummary = activeCollectionId
    ? collections.find((c) => c.id === activeCollectionId) || null
    : null;
  const localGuestCounts = offerLocalImport ? getLocalGuestCounts() : { collections: 0, items: 0 };

  const isOnSettings = settingsTab !== null && principal.type === 'user';
  const canAddItem = Boolean(
    !isOnSettings &&
      activeCollectionId &&
      principal.type !== 'guest' &&
      activeCollectionSummary?.canEdit
  );

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-stone-900 pb-20 md:pb-0">
      <Navbar
        principal={principal}
        tabCollections={visibleTabCollections}
        activeCollectionId={isOnSettings ? null : activeCollectionId}
        activeCollectionName={isOnSettings ? null : activeCollectionSummary?.name ?? null}
        activeSettingsTab={isOnSettings ? settingsTab : null}
        pendingUsersCount={pendingUsersCount}
        canAddItem={canAddItem}
        onAddItem={() => setAddItemRequestNonce((n) => n + 1)}
        onGoHome={handleGoHome}
        onSelectCollection={handleSelectCollection}
        onOpenSettings={(tab) => {
          setAddItemRequestNonce(0);
          setSettingsTab(tab || 'account');
        }}
        onPromptSignUp={() => handleExitLocalGuest('register')}
        onLogout={handleLogout}
      />

      {isOnSettings && settingsTab ? (
        <SettingsPage
          principal={principal}
          activeTab={settingsTab}
          collections={collections}
          families={families}
          pendingUsersCount={pendingUsersCount}
          onSelectTab={setSettingsTab}
          onBack={() => {
            setSettingsTab(null);
            refreshProfileAndCollections();
          }}
          onPrincipalUpdated={(nextPrincipal) => {
            invalidateWorkspaceCache();
            setPrincipal(nextPrincipal);
            setWorkspaceRefreshTick((t) => t + 1);
          }}
          onFamiliesChanged={() => {
            invalidateWorkspaceCache();
            refreshProfileAndCollections();
            setWorkspaceRefreshTick((t) => t + 1);
          }}
          onCollectionsChanged={refreshProfileAndCollections}
          onTabPreferencesOptimisticChange={handleOptimisticTabPreferences}
          onOpenCustomizeCollection={(detail) => setBuilderTarget(detail)}
          onCreateCollection={() => setBuilderTarget(null)}
          onPendingCountChanged={setPendingUsersCount}
          onAccountDeleted={() => {
            handleForcedLogout();
            notify('Your account and all owned data have been permanently deleted.');
          }}
          onLogout={() => {
            setSettingsTab(null);
            handleLogout();
          }}
          onNotify={notify}
        />
      ) : (
        <>
          {/* Optional Import Banner for untagged local guest collections */}
          {offerLocalImport && principal.type === 'user' && localGuestCounts.collections > 0 && (
            <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-5">
              <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <HardDrive className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                  <div className="text-xs text-emerald-950 space-y-0.5">
                    <p className="font-semibold text-sm">
                      Found {localGuestCounts.collections} local Guest Mode{' '}
                      {localGuestCounts.collections === 1 ? 'collection' : 'collections'} in this browser
                    </p>
                    <p className="text-emerald-800/90">
                      Import {localGuestCounts.items} local {localGuestCounts.items === 1 ? 'item' : 'items'} into your account, or dismiss to leave them in browser storage.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={migratingLocal}
                    onClick={async () => {
                      await runLocalGuestMigration(principal);
                      await refreshProfileAndCollections();
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                  >
                    {migratingLocal ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    {migratingLocal ? 'Importing...' : 'Import to Account'}
                  </button>
                  <button
                    type="button"
                    disabled={migratingLocal}
                    onClick={() => setOfferLocalImport(false)}
                    className="px-3 py-2 rounded-xl bg-white border border-emerald-200 hover:bg-emerald-100/60 text-emerald-900 text-xs font-semibold cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeCollectionId ? (
            <CollectionWorkspace
              key={activeCollectionId}
              collectionId={activeCollectionId}
              initialSummary={activeCollectionSummary}
              currentUserId={principal.id}
              addItemRequestNonce={addItemRequestNonce}
              showHeaderManageActions={principal.type === 'local_guest'}
              onBack={() => {
                setAddItemRequestNonce(0);
                setActiveCollectionId(null);
                refreshProfileAndCollections();
              }}
              onOpenCustomize={(detail) => setBuilderTarget(detail)}
              onItemCountChanged={refreshProfileAndCollections}
              onNotify={notify}
              refreshTrigger={workspaceRefreshTick}
            />
          ) : (
            <CollectionsHome
              principal={principal}
              collections={collections}
              loading={loadingCollections}
              onSelectCollection={handleSelectCollection}
              onCreateCollection={() => setBuilderTarget(null)}
              onOpenFamilies={() => setSettingsTab('families')}
              onPromptSignUp={() => handleExitLocalGuest('register')}
            />
          )}
        </>
      )}

      {/* Create / Edit Collection Structure Modal (Users & Local Guests) */}
      {builderTarget !== undefined &&
        (principal.type === 'user' || principal.type === 'local_guest') && (
          <CollectionBuilderModal
            existingCollection={builderTarget}
            families={principal.type === 'user' ? families : []}
            onClose={() => setBuilderTarget(undefined)}
            onSaved={(savedCol, isNew) => {
              setBuilderTarget(undefined);
              invalidateWorkspaceCache(savedCol.id);
              refreshProfileAndCollections();
              setWorkspaceRefreshTick((t) => t + 1);
              if (isNew) {
                setSettingsTab(null);
                setAddItemRequestNonce(0);
                setActiveCollectionId(savedCol.id);
                notify(`Created "${savedCol.name}"!`);
              } else {
                notify(`Updated "${savedCol.name}".`);
              }
            }}
            onDeleted={(deletedId) => {
              setBuilderTarget(undefined);
              invalidateWorkspaceCache(deletedId);
              if (activeCollectionId === deletedId) {
                setAddItemRequestNonce(0);
                setActiveCollectionId(null);
              }
              refreshProfileAndCollections();
              notify('Collection deleted.');
            }}
          />
        )}

      {/* Mobile Bottom Navigation Bar */}
      <MobileBottomNav
        principal={principal}
        tabCollections={visibleTabCollections}
        activeCollectionId={isOnSettings ? null : activeCollectionId}
        activeSettingsTab={isOnSettings ? settingsTab : null}
        pendingUsersCount={pendingUsersCount}
        onGoHome={handleGoHome}
        onSelectCollection={handleSelectCollection}
        onOpenSettings={(tab) => {
          setAddItemRequestNonce(0);
          setSettingsTab(tab || 'account');
        }}
      />

      {/* Toast Notification */}
      {toastElement}
    </div>
  );
}
