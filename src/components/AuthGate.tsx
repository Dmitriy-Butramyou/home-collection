import React, { useState, useEffect } from 'react';
import { AuthUser } from '../types';
import {
  Lock,
  KeyRound,
  ArrowRight,
  AlertCircle,
  Users,
  ShieldCheck,
  UserCheck,
  Delete,
  Unlock,
} from 'lucide-react';

interface AuthGateProps {
  allowedProfiles?: AuthUser[];
  onLoginSuccess: (token: string, user: AuthUser, rememberMe?: boolean) => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({ onLoginSuccess }) => {
  const [accessMode, setAccessMode] = useState<'guest' | 'owner'>('guest');

  // Guest PIN state
  const [guestPin, setGuestPin] = useState('');
  const [isGuestLoading, setIsGuestLoading] = useState(false);
  const [guestError, setGuestError] = useState<string | null>(null);

  // Owner form state
  const [ownerUsername, setOwnerUsername] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [ownerRememberMe, setOwnerRememberMe] = useState(false);
  const [isOwnerLoading, setIsOwnerLoading] = useState(false);
  const [ownerError, setOwnerError] = useState<string | null>(null);

  // Handle Guest PIN pad button press
  const handlePinDigit = (digit: string) => {
    if (guestPin.length < 8) {
      setGuestPin((prev) => prev + digit);
      setGuestError(null);
    }
  };

  const handlePinBackspace = () => {
    setGuestPin((prev) => prev.slice(0, -1));
    setGuestError(null);
  };

  const handlePinClear = () => {
    setGuestPin('');
    setGuestError(null);
  };

  // Submit Guest PIN
  const handleGuestSubmit = async (pinToVerify?: string) => {
    const finalPin = (pinToVerify !== undefined ? pinToVerify : guestPin).trim();
    if (!finalPin) {
      setGuestError('Please enter your 4-digit PIN');
      return;
    }

    setGuestError(null);
    setIsGuestLoading(true);

    try {
      const res = await fetch('/api/auth/guest-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: finalPin }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Incorrect Guest PIN');
      }

      onLoginSuccess(data.token, data.user, false);
    } catch (err: any) {
      setGuestError(err.message || 'Incorrect PIN');
      setGuestPin('');
    } finally {
      setIsGuestLoading(false);
    }
  };

  // Submit Owner Login
  const handleOwnerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ownerUsername.trim()) {
      setOwnerError('Username is required');
      return;
    }
    if (!ownerPassword.trim()) {
      setOwnerError('Password or PIN is required');
      return;
    }

    setOwnerError(null);
    setIsOwnerLoading(true);

    try {
      const res = await fetch('/api/auth/owner-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: ownerUsername.trim(),
          password: ownerPassword.trim(),
          rememberMe: ownerRememberMe,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Invalid credentials');
      }

      onLoginSuccess(data.token, data.user, ownerRememberMe);
    } catch (err: any) {
      setOwnerError(err.message || 'Authentication failed');
    } finally {
      setIsOwnerLoading(false);
    }
  };

  // Allow physical keyboard entry on guest pin pad
  useEffect(() => {
    if (accessMode !== 'guest') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        handlePinDigit(e.key);
      } else if (e.key === 'Backspace') {
        handlePinBackspace();
      } else if (e.key === 'Enter') {
        handleGuestSubmit();
      } else if (e.key === 'Escape') {
        handlePinClear();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [accessMode, guestPin]);

  return (
    <div className="min-h-screen bg-stone-950 text-stone-100 flex flex-col justify-center items-center p-4 selection:bg-amber-900">
      {/* Background ambient lighting */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-amber-900/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 left-1/2 -translate-x-1/2 translate-y-1/2 w-96 h-96 bg-stone-800/20 rounded-full blur-3xl pointer-events-none" />

      <div className="relative z-10 w-full max-w-md bg-stone-900/90 border border-stone-800 backdrop-blur-xl rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6 animate-in fade-in zoom-in-95 duration-200">
        {/* Header Branding */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-amber-700/30 border border-amber-600/40 text-amber-400 mb-1 shadow-inner">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="font-editorial text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Home Collection
          </h1>
          <p className="text-xs text-stone-400 max-w-xs mx-auto">
            Private catalog of physical books, vinyl pressings, and board games.
          </p>
        </div>

        {/* Mode Selector Tabs */}
        <div className="grid grid-cols-2 p-1 bg-stone-950/80 rounded-2xl border border-stone-800">
          <button
            type="button"
            id="tab-guest-access"
            onClick={() => {
              setAccessMode('guest');
              setGuestError(null);
            }}
            className={`flex items-center justify-center gap-2 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
              accessMode === 'guest'
                ? 'bg-amber-700 text-white shadow-md'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Guest Access</span>
          </button>

          <button
            type="button"
            id="tab-owner-access"
            onClick={() => {
              setAccessMode('owner');
              setOwnerError(null);
            }}
            className={`flex items-center justify-center gap-2 py-2.5 text-xs font-bold rounded-xl transition-all cursor-pointer ${
              accessMode === 'owner'
                ? 'bg-stone-800 text-amber-300 border border-stone-700/80 shadow-md'
                : 'text-stone-400 hover:text-stone-200'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Owner Login</span>
          </button>
        </div>

        {/* ================= GUEST ACCESS (PIN PAD) ================= */}
        {accessMode === 'guest' && (
          <div className="space-y-5 animate-in fade-in duration-150">
            <div className="text-center space-y-1">
              <p className="text-xs font-semibold text-stone-300">
                Enter 4-digit Guest PIN
              </p>
            </div>

            {/* Error Message */}
            {guestError && (
              <div className="p-3 bg-rose-950/60 border border-rose-800 text-rose-300 text-xs rounded-xl flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{guestError}</span>
              </div>
            )}

            {/* PIN Dots Display */}
            <div className="flex justify-center items-center gap-3 py-2">
              {[0, 1, 2, 3].map((idx) => {
                const filled = guestPin.length > idx;
                return (
                  <div
                    key={idx}
                    className={`w-4 h-4 rounded-full border-2 transition-all duration-150 ${
                      filled
                        ? 'bg-amber-500 border-amber-400 scale-110 shadow-sm shadow-amber-500/50'
                        : 'bg-stone-950 border-stone-700'
                    }`}
                  />
                );
              })}
            </div>

            {/* Interactive PIN Pad Grid */}
            <div className="grid grid-cols-3 gap-2.5 max-w-[280px] mx-auto pt-1">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  id={`btn-pin-${digit}`}
                  onClick={() => handlePinDigit(digit)}
                  className="h-14 rounded-2xl bg-stone-950/70 hover:bg-stone-800 border border-stone-800 hover:border-amber-600/50 text-white font-mono text-xl font-bold transition-all active:scale-95 flex items-center justify-center cursor-pointer shadow-sm select-none"
                >
                  {digit}
                </button>
              ))}

              {/* Clear / Backspace */}
              <button
                type="button"
                id="btn-pin-backspace"
                onClick={handlePinBackspace}
                className="h-14 rounded-2xl bg-stone-950/40 hover:bg-stone-800/80 border border-stone-800 text-stone-400 hover:text-stone-200 transition-all active:scale-95 flex items-center justify-center cursor-pointer select-none"
                title="Backspace"
              >
                <Delete className="w-5 h-5" />
              </button>

              {/* 0 */}
              <button
                type="button"
                id="btn-pin-0"
                onClick={() => handlePinDigit('0')}
                className="h-14 rounded-2xl bg-stone-950/70 hover:bg-stone-800 border border-stone-800 hover:border-amber-600/50 text-white font-mono text-xl font-bold transition-all active:scale-95 flex items-center justify-center cursor-pointer shadow-sm select-none"
              >
                0
              </button>

              {/* Submit Button */}
              <button
                type="button"
                id="btn-pin-submit"
                onClick={() => handleGuestSubmit()}
                disabled={isGuestLoading || guestPin.length === 0}
                className="h-14 rounded-2xl bg-amber-700 hover:bg-amber-600 disabled:opacity-40 disabled:cursor-not-allowed border border-amber-600 text-white transition-all active:scale-95 flex items-center justify-center cursor-pointer shadow-md select-none"
                title="Unlock as Guest"
              >
                {isGuestLoading ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <ArrowRight className="w-5 h-5" />
                )}
              </button>
            </div>
          </div>
        )}

        {/* ================= OWNER ACCESS (USERNAME / PASSWORD) ================= */}
        {accessMode === 'owner' && (
          <form onSubmit={handleOwnerSubmit} className="space-y-4 animate-in fade-in duration-150">
            {/* Error Message */}
            {ownerError && (
              <div className="p-3 bg-rose-950/60 border border-rose-800 text-rose-300 text-xs rounded-xl flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{ownerError}</span>
              </div>
            )}

            {/* Username input */}
            <div>
              <label
                htmlFor="input-owner-username"
                className="block text-xs font-semibold text-stone-300 mb-1.5"
              >
                Username
              </label>
              <div className="relative">
                <UserCheck className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-500" />
                <input
                  id="input-owner-username"
                  type="text"
                  value={ownerUsername}
                  onChange={(e) => setOwnerUsername(e.target.value)}
                  placeholder="Username"
                  required
                  className="w-full pl-10 pr-4 py-2.5 bg-stone-950 border border-stone-700 rounded-xl text-white placeholder:text-stone-600 text-sm focus:outline-none focus:ring-2 focus:ring-amber-600"
                />
              </div>
            </div>

            {/* Password input */}
            <div>
              <label
                htmlFor="input-owner-password"
                className="block text-xs font-semibold text-stone-300 mb-1.5"
              >
                Password / Secret PIN
              </label>
              <div className="relative">
                <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-500" />
                <input
                  id="input-owner-password"
                  type="password"
                  value={ownerPassword}
                  onChange={(e) => setOwnerPassword(e.target.value)}
                  placeholder="Enter your password"
                  autoFocus
                  required
                  className="w-full pl-10 pr-4 py-2.5 bg-stone-950 border border-stone-700 rounded-xl text-white placeholder:text-stone-600 text-sm focus:outline-none focus:ring-2 focus:ring-amber-600"
                />
              </div>
            </div>

            {/* Remember Me */}
            <div className="flex items-center justify-between text-xs text-stone-400 pt-1">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={ownerRememberMe}
                  onChange={(e) => setOwnerRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded-sm border-stone-700 bg-stone-950 text-amber-600 focus:ring-0 focus:ring-offset-0"
                />
                <span>Keep owner session active</span>
              </label>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              id="btn-owner-login-submit"
              disabled={isOwnerLoading || !ownerPassword.trim()}
              className="w-full py-3.5 px-4 bg-amber-700 hover:bg-amber-600 text-white font-bold rounded-xl shadow-lg transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer active:scale-98"
            >
              <span>{isOwnerLoading ? 'Verifying credentials...' : 'Sign In as Owner'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
