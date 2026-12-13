import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Clock,
  HardDrive,
  KeyRound,
  Layers,
  Mail,
  Sparkles,
  User,
  Users,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import {
  getLocalGuestCounts,
  markPendingMigrationFor,
} from '../lib/localGuestStore';
import type { AuthPrincipal, BasicFamily } from '../types';

interface AuthGateProps {
  pendingInviteCode?: string | null;
  initialRightMode?: 'login' | 'register';
  onAuthSuccess: (
    token: string,
    principal: AuthPrincipal,
    families: BasicFamily[],
    rememberMe: boolean
  ) => void;
  onEnterLocalGuest: () => void;
}

type RightPanelMode = 'login' | 'register' | 'pending';

export const AuthGate: React.FC<AuthGateProps> = ({
  pendingInviteCode,
  initialRightMode,
  onAuthSuccess,
  onEnterLocalGuest,
}) => {
  const [rightMode, setRightMode] = useState<RightPanelMode>(
    initialRightMode || (pendingInviteCode ? 'register' : 'login')
  );

  // Sign In state (handles both registered Users and shared read-only Guest accounts)
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);

  // Sign Up state
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');

  // Pending approval confirmation state
  const [pendingMessage, setPendingMessage] = useState<string>('');
  const [pendingAccountLabel, setPendingAccountLabel] = useState<string>('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorTone, setErrorTone] = useState<'error' | 'warning'>('error');

  const localCounts = getLocalGuestCounts();

  const switchRightMode = (next: RightPanelMode) => {
    setRightMode(next);
    setError(null);
    setErrorTone('error');
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrorTone('error');
    setLoading(true);
    try {
      const res = await apiRequest<{
        token: string;
        principal: AuthPrincipal;
        families: BasicFamily[];
      }>('/api/auth/login', {
        method: 'POST',
        bypassLocalGuest: true,
        body: {
          identifier: identifier.trim(),
          password: loginPassword,
          rememberMe,
        },
        skipAuthRedirect: true,
      });
      onAuthSuccess(res.token, res.principal, res.families, rememberMe);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'ACCOUNT_PENDING') {
          setErrorTone('warning');
        }
        setError(err.message);
      } else {
        setError('Unable to sign in.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrorTone('error');
    setLoading(true);
    try {
      const normalizedEmail = email.trim().toLowerCase();
      const normalizedUsername = username.trim().toLowerCase();

      const res = await apiRequest<{
        token?: string;
        pendingApproval?: boolean;
        approvalStatus?: string;
        message?: string;
        principal?: AuthPrincipal;
        families?: BasicFamily[];
      }>('/api/auth/register', {
        method: 'POST',
        bypassLocalGuest: true,
        body: {
          email: normalizedEmail,
          username: normalizedUsername,
          displayName: displayName.trim(),
          password: registerPassword,
          rememberMe: true,
        },
        skipAuthRedirect: true,
      });

      // Tag any local guest collections so they auto-migrate to this account
      if (localCounts.collections > 0) {
        markPendingMigrationFor({
          email: normalizedEmail,
          username: normalizedUsername,
        });
      }

      if (res.pendingApproval || !res.token || !res.principal) {
        setPendingMessage(
          res.message ||
            'Your account has been created and is waiting for administrator approval before you can sign in.'
        );
        setPendingAccountLabel(normalizedUsername || normalizedEmail);
        setRegisterPassword('');
        setRightMode('pending');
        return;
      }

      onAuthSuccess(res.token, res.principal, res.families || [], true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create account.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-stone-900 flex flex-col justify-center items-center px-4 py-10 sm:py-14 relative overflow-hidden">
      {/* Subtle warm atmospheric background matching editorial theme */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-28 -right-24 w-[28rem] h-[28rem] rounded-full bg-amber-200/35 blur-3xl" />
        <div className="absolute -bottom-32 -left-24 w-[26rem] h-[26rem] rounded-full bg-emerald-100/45 blur-3xl" />
      </div>

      <div className="relative w-full max-w-4xl space-y-8">
        {/* Centered Brand Header */}
        <div className="text-center space-y-2.5">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-stone-900 text-amber-300 shadow-lg shadow-stone-900/15 mb-1">
            <Layers className="w-6 h-6" />
          </div>
          <h1 className="font-editorial text-4xl sm:text-[2.6rem] font-semibold tracking-tight text-stone-900 leading-none">
            Home Collection
          </h1>
          <p className="text-sm text-stone-500 max-w-md mx-auto leading-relaxed">
            Customizable personal &amp; family collections, member trackers, and private guest access.
          </p>
        </div>

        {/* Invite banner if arrived via ?invite=CODE */}
        {pendingInviteCode && (
          <div className="max-w-2xl mx-auto bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3 text-sm text-amber-950">
            <Users className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">You have a Family invite code ready!</p>
              <p className="text-amber-800/90 text-xs mt-0.5">
                Sign in or create an account on the right to join with code{' '}
                <span className="font-mono font-semibold bg-amber-100 px-1.5 py-0.5 rounded">
                  {pendingInviteCode}
                </span>
                .
              </p>
            </div>
          </div>
        )}

        {/* Two-Column Split Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
          {/* LEFT CARD: Local Browser Guest Mode */}
          <section className="bg-white border border-stone-200/90 rounded-3xl shadow-xl shadow-stone-900/5 p-7 sm:p-9 flex flex-col justify-between">
            <div className="space-y-6">
              <div className="text-center space-y-3">
                <div className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-stone-100 text-stone-700 border border-stone-200/70">
                  <HardDrive className="w-5 h-5" />
                </div>
                <h2 className="font-editorial text-3xl font-semibold text-stone-900">
                  Guest Mode
                </h2>
                <p className="text-sm text-stone-500 leading-relaxed max-w-xs mx-auto">
                  Open guest mode to create and track collections locally in this browser without an account. Your data stays entirely on your device.
                </p>
              </div>

              <ul className="space-y-3 pt-1 text-sm text-stone-700">
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-stone-500 shrink-0 mt-0.5" />
                  <span>Immediate access — no registration required</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-stone-500 shrink-0 mt-0.5" />
                  <span>Data remains 100% local in your browser</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-stone-500 shrink-0 mt-0.5" />
                  <span>Automatically migrates to your account when you sign up</span>
                </li>
              </ul>

              {localCounts.collections > 0 && (
                <div className="px-3.5 py-2.5 rounded-xl bg-amber-50/80 border border-amber-200/80 text-xs text-amber-900 text-center font-medium">
                  {localCounts.collections}{' '}
                  {localCounts.collections === 1 ? 'collection' : 'collections'} ({localCounts.items}{' '}
                  {localCounts.items === 1 ? 'item' : 'items'}) saved locally in this browser
                </div>
              )}
            </div>

            <div className="pt-7 space-y-3">
              <button
                type="button"
                onClick={onEnterLocalGuest}
                className="w-full py-3.5 px-4 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm"
              >
                {localCounts.collections > 0 ? 'Resume Guest Mode' : 'Continue in Guest Mode'}
                <ArrowRight className="w-4 h-4" />
              </button>
              <p className="text-xs text-stone-400 text-center">
                Your collections stay private on this device.
              </p>
            </div>
          </section>

          {/* RIGHT CARD: Sign In / Sign Up / Pending Approval */}
          <section className="bg-white border border-stone-200/90 rounded-3xl shadow-xl shadow-stone-900/5 p-7 sm:p-9 flex flex-col justify-between">
            {rightMode === 'login' && (
              <>
                <div className="space-y-6">
                  <div className="text-center space-y-2">
                    <h2 className="font-editorial text-3xl font-semibold text-stone-900">
                      Sign In
                    </h2>
                    <p className="text-sm text-stone-500 leading-relaxed max-w-xs mx-auto">
                      Access your account to sync across devices, or sign in with shared guest credentials.
                    </p>
                  </div>

                  {error && (
                    <div
                      className={`flex items-start gap-2.5 p-3.5 rounded-xl border text-xs font-medium ${
                        errorTone === 'warning'
                          ? 'bg-amber-50 border-amber-200 text-amber-900'
                          : 'bg-rose-50 border-rose-200 text-rose-800'
                      }`}
                    >
                      {errorTone === 'warning' ? (
                        <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                      )}
                      <span>{error}</span>
                    </div>
                  )}

                  <form id="auth-login-form" onSubmit={handleLogin} className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                        Email or Username
                      </label>
                      <div className="relative">
                        <User className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={identifier}
                          onChange={(e) => setIdentifier(e.target.value)}
                          placeholder="you@example.com or username"
                          autoComplete="username"
                          required
                          className="w-full pl-10 pr-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:border-stone-400 focus:bg-white transition-all"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-stone-700 mb-1.5">
                        Password
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="password"
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          placeholder="Enter your password"
                          autoComplete="current-password"
                          required
                          className="w-full pl-10 pr-3.5 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:border-stone-400 focus:bg-white transition-all"
                        />
                      </div>
                    </div>

                    <label className="flex items-center gap-2 text-xs text-stone-600 cursor-pointer select-none pt-0.5">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="rounded border-stone-300 text-stone-900 focus:ring-stone-900"
                      />
                      Keep me signed in for 30 days
                    </label>
                  </form>
                </div>

                <div className="pt-6 space-y-4">
                  <button
                    type="submit"
                    form="auth-login-form"
                    disabled={loading}
                    className="w-full py-3.5 px-4 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm"
                  >
                    {loading ? 'Signing in...' : 'Sign In'}
                    {!loading && <ArrowRight className="w-4 h-4" />}
                  </button>

                  <p className="text-xs text-stone-500 text-center">
                    Don&apos;t have an account?{' '}
                    <button
                      type="button"
                      onClick={() => switchRightMode('register')}
                      className="font-semibold text-stone-900 hover:underline cursor-pointer"
                    >
                      Sign Up
                    </button>
                  </p>
                </div>
              </>
            )}

            {rightMode === 'register' && (
              <>
                <div className="space-y-4">
                  <div className="text-center space-y-1.5">
                    <h2 className="font-editorial text-3xl font-semibold text-stone-900">
                      Create Account
                    </h2>
                    <p className="text-xs text-stone-500 leading-relaxed max-w-xs mx-auto">
                      New accounts require administrator approval before gaining access.
                    </p>
                  </div>

                  {localCounts.collections > 0 && (
                    <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200/80 text-[11px] text-emerald-900 font-medium">
                      Your {localCounts.collections} local{' '}
                      {localCounts.collections === 1 ? 'collection' : 'collections'} will automatically migrate once approved.
                    </div>
                  )}

                  {error && (
                    <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                      <span>{error}</span>
                    </div>
                  )}

                  <form id="auth-register-form" onSubmit={handleRegister} className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-stone-700 mb-1">
                        Display Name
                      </label>
                      <div className="relative">
                        <Sparkles className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder="e.g. Dima or Masha"
                          required
                          maxLength={64}
                          className="w-full pl-10 pr-3.5 py-2 bg-stone-50 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:border-stone-400 focus:bg-white transition-all"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-stone-700 mb-1">
                        Username
                      </label>
                      <div className="relative">
                        <User className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder="lowercase handle"
                          autoComplete="username"
                          required
                          minLength={2}
                          maxLength={32}
                          className="w-full pl-10 pr-3.5 py-2 bg-stone-50 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:border-stone-400 focus:bg-white transition-all"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-stone-700 mb-1">
                        Email
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@example.com"
                          autoComplete="email"
                          required
                          className="w-full pl-10 pr-3.5 py-2 bg-stone-50 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:border-stone-400 focus:bg-white transition-all"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-stone-700 mb-1">
                        Password
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="password"
                          value={registerPassword}
                          onChange={(e) => setRegisterPassword(e.target.value)}
                          placeholder="At least 6 characters"
                          autoComplete="new-password"
                          required
                          minLength={6}
                          className="w-full pl-10 pr-3.5 py-2 bg-stone-50 border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-stone-900/15 focus:border-stone-400 focus:bg-white transition-all"
                        />
                      </div>
                    </div>
                  </form>
                </div>

                <div className="pt-5 space-y-3.5">
                  <button
                    type="submit"
                    form="auth-register-form"
                    disabled={loading}
                    className="w-full py-3.5 px-4 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm"
                  >
                    {loading ? 'Creating account...' : 'Create Account'}
                    {!loading && <ArrowRight className="w-4 h-4" />}
                  </button>

                  <p className="text-xs text-stone-500 text-center">
                    Already have an account?{' '}
                    <button
                      type="button"
                      onClick={() => switchRightMode('login')}
                      className="font-semibold text-stone-900 hover:underline cursor-pointer"
                    >
                      Sign In
                    </button>
                  </p>
                </div>
              </>
            )}

            {rightMode === 'pending' && (
              <div className="flex-1 flex flex-col justify-between text-center space-y-6 py-2">
                <div className="space-y-4 my-auto">
                  <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-amber-50 text-amber-700 border border-amber-200">
                    <Clock className="w-6 h-6" />
                  </div>
                  <div className="space-y-2">
                    <h2 className="font-editorial text-3xl font-semibold text-stone-900">
                      Approval Pending
                    </h2>
                    {pendingAccountLabel && (
                      <p className="text-xs font-semibold text-stone-600">
                        Account: <span className="font-mono text-stone-900">@{pendingAccountLabel}</span>
                      </p>
                    )}
                    <p className="text-sm text-stone-600 leading-relaxed max-w-xs mx-auto">
                      {pendingMessage}
                    </p>
                  </div>

                  {localCounts.collections > 0 && (
                    <div className="p-3.5 rounded-2xl bg-emerald-50/90 border border-emerald-200 text-xs text-emerald-900 leading-relaxed">
                      Your {localCounts.collections} local Guest Mode{' '}
                      {localCounts.collections === 1 ? 'collection is' : 'collections are'} safely stored in this browser and will automatically migrate the first time you sign in after approval.
                    </div>
                  )}
                </div>

                <div className="space-y-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => switchRightMode('login')}
                    className="w-full py-3 px-4 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-semibold transition-colors cursor-pointer"
                  >
                    Back to Sign In
                  </button>
                  <button
                    type="button"
                    onClick={onEnterLocalGuest}
                    className="w-full py-2.5 px-4 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Continue in Guest Mode meanwhile
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
