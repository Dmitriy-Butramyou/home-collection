import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import {
  apiRequest,
  ApiError,
  clearStoredToken,
  getStoredToken,
  setUnauthorizedHandler,
  storeToken,
} from './lib/api';
import type {
  AuthPrincipal,
  BasicFamily,
  CollectionDetail,
  CollectionSummary,
} from './types';
import { AuthGate } from './components/AuthGate';
import { Navbar } from './components/Navbar';
import { CollectionsHome } from './components/CollectionsHome';
import { CollectionWorkspace } from './components/CollectionWorkspace';
import { CollectionBuilderModal } from './components/CollectionBuilderModal';
import { FamilyModal } from './components/FamilyModal';
import { GuestAccessModal } from './components/GuestAccessModal';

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

  const [activeCollectionId, setActiveCollectionId] = useState<string | null>(null);
  const [workspaceRefreshTick, setWorkspaceRefreshTick] = useState(0);

  // Modals
  const [builderTarget, setBuilderTarget] = useState<CollectionDetail | null | undefined>(
    undefined
  ); // undefined = closed, null = create, CollectionDetail = edit
  const [showFamilyModal, setShowFamilyModal] = useState(false);
  const [showGuestModal, setShowGuestModal] = useState(false);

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
    }, 3800);
  }, []);

  const handleForcedLogout = useCallback(() => {
    clearStoredToken();
    setPrincipal(null);
    setFamilies([]);
    setCollections([]);
    setActiveCollectionId(null);
    setBuilderTarget(undefined);
    setShowFamilyModal(false);
    setShowGuestModal(false);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(handleForcedLogout);
    return () => setUnauthorizedHandler(null);
  }, [handleForcedLogout]);

  const refreshProfileAndCollections = useCallback(async () => {
    setLoadingCollections(true);
    try {
      const [meRes, colRes] = await Promise.all([
        apiRequest<{ principal: AuthPrincipal; families: BasicFamily[] }>('/api/auth/me'),
        apiRequest<{ collections: CollectionSummary[] }>('/api/collections'),
      ]);
      setPrincipal(meRes.principal);
      setFamilies(meRes.families || []);
      setCollections(colRes.collections || []);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        handleForcedLogout();
      }
    } finally {
      setLoadingCollections(false);
    }
  }, [handleForcedLogout]);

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
      if (!token) {
        setBootstrapping(false);
        return;
      }
      try {
        const meRes = await apiRequest<{ principal: AuthPrincipal; families: BasicFamily[] }>(
          '/api/auth/me',
          { skipAuthRedirect: true }
        );
        setPrincipal(meRes.principal);
        setFamilies(meRes.families || []);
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
    };
    init();
  }, [consumePendingInviteIfPossible]);

  const handleAuthSuccess = async (
    token: string,
    nextPrincipal: AuthPrincipal,
    nextFamilies: BasicFamily[],
    rememberMe: boolean
  ) => {
    storeToken(token, rememberMe);
    setPrincipal(nextPrincipal);
    setFamilies(nextFamilies);

    if (pendingInviteCode && nextPrincipal.type === 'user') {
      await consumePendingInviteIfPossible(nextPrincipal, pendingInviteCode);
    } else {
      await refreshProfileAndCollections();
    }
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST', skipAuthRedirect: true });
    } catch {
      // ignore
    }
    handleForcedLogout();
  };

  if (bootstrapping) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center text-stone-500 gap-2 text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-stone-700" />
        Loading Home Collection...
      </div>
    );
  }

  if (!principal) {
    return (
      <AuthGate
        pendingInviteCode={pendingInviteCode}
        onAuthSuccess={handleAuthSuccess}
      />
    );
  }

  const activeCollectionSummary = activeCollectionId
    ? collections.find((c) => c.id === activeCollectionId) || null
    : null;

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-stone-900">
      <Navbar
        principal={principal}
        activeCollectionName={activeCollectionSummary?.name ?? null}
        familyCount={families.length}
        onGoHome={() => {
          setActiveCollectionId(null);
          refreshProfileAndCollections();
        }}
        onOpenFamilies={() => setShowFamilyModal(true)}
        onOpenGuests={() => setShowGuestModal(true)}
        onLogout={handleLogout}
      />

      {activeCollectionId ? (
        <CollectionWorkspace
          collectionId={activeCollectionId}
          onBack={() => {
            setActiveCollectionId(null);
            refreshProfileAndCollections();
          }}
          onOpenCustomize={(detail) => setBuilderTarget(detail)}
          onNotify={notify}
          refreshTrigger={workspaceRefreshTick}
        />
      ) : (
        <CollectionsHome
          principal={principal}
          collections={collections}
          loading={loadingCollections}
          onSelectCollection={(id) => setActiveCollectionId(id)}
          onCreateCollection={() => setBuilderTarget(null)}
          onOpenFamilies={() => setShowFamilyModal(true)}
        />
      )}

      {/* Create / Edit Collection Structure Modal */}
      {builderTarget !== undefined && principal.type === 'user' && (
        <CollectionBuilderModal
          existingCollection={builderTarget}
          families={families}
          onClose={() => setBuilderTarget(undefined)}
          onSaved={(savedCol, isNew) => {
            setBuilderTarget(undefined);
            refreshProfileAndCollections();
            setWorkspaceRefreshTick((t) => t + 1);
            if (isNew) {
              setActiveCollectionId(savedCol.id);
              notify(`Created "${savedCol.name}"!`);
            } else {
              notify(`Updated "${savedCol.name}".`);
            }
          }}
          onDeleted={(deletedId) => {
            setBuilderTarget(undefined);
            if (activeCollectionId === deletedId) {
              setActiveCollectionId(null);
            }
            refreshProfileAndCollections();
            notify('Collection deleted.');
          }}
        />
      )}

      {/* Family & Invites Modal */}
      {showFamilyModal && principal.type === 'user' && (
        <FamilyModal
          onClose={() => setShowFamilyModal(false)}
          onFamiliesChanged={() => {
            refreshProfileAndCollections();
            setWorkspaceRefreshTick((t) => t + 1);
          }}
          onNotify={notify}
        />
      )}

      {/* Guest Access Modal */}
      {showGuestModal && principal.type === 'user' && (
        <GuestAccessModal
          collections={collections}
          families={families}
          onClose={() => setShowGuestModal(false)}
          onNotify={notify}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm">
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
      )}
    </div>
  );
}
