import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import { Lock, ShieldCheck, KeyRound, Eye, EyeOff, LogOut, Sun, Moon, Wifi } from 'lucide-react';
import { CURRENCIES, type UserVaultDoc } from '../types/ledger';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthAndVaultGateProps {
  user: User | null;
  vault: UserVaultDoc | null;
  loadingVault: boolean;
  onGoogleSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onCreateVault: (passphrase: string, currency: string, rememberOnDevice: boolean) => Promise<void>;
  onUnlockVault: (passphrase: string, rememberOnDevice: boolean) => Promise<void>;
  isDark: boolean;
  onToggleTheme: () => void;
  authError: string | null;
}

export const AuthAndVaultGate: React.FC<AuthAndVaultGateProps> = ({
  user,
  vault,
  loadingVault,
  onGoogleSignIn,
  onSignOut,
  onCreateVault,
  onUnlockVault,
  isDark,
  onToggleTheme,
  authError,
}) => {
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [rememberOnDevice, setRememberOnDevice] = useState(true);
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSignInClick = async () => {
    setLocalError(null);
    setSubmitting(true);
    try {
      await onGoogleSignIn();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to sign in with Google.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVaultSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (passphrase.length < 8) {
      setLocalError('Passphrase must be at least 8 characters long.');
      return;
    }
    if (passphrase !== confirmPassphrase) {
      setLocalError('Passphrases do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await onCreateVault(passphrase, currency, rememberOnDevice);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to initialize encrypted vault.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!passphrase) {
      setLocalError('Please enter your vault passphrase.');
      return;
    }

    setSubmitting(true);
    try {
      await onUnlockVault(passphrase, rememberOnDevice);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Incorrect vault passphrase.');
    } finally {
      setSubmitting(false);
    }
  };

  const displayError = localError || authError;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="flex items-center justify-between gap-8 px-6 py-4 border-b border-slate-200 dark:border-slate-800/80 bg-white/80 dark:bg-slate-950/80 backdrop-blur-md">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <div className="w-8 h-8 rounded-lg bg-slate-900 dark:bg-emerald-500/15 border border-slate-800 dark:border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <span className="text-lg font-bold tracking-tight">VaultLedger</span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <PWAInstallButton />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left Narrative Column */}
          <div className="lg:col-span-6 space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400 tracking-wide">
                End-to-End Encrypted Personal Finance
              </p>
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight [text-wrap:balance]">
                Your income and expenses, encrypted before they leave your device.
              </h1>
              <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                Track cashflow across phone, tablet, and desktop with real-time cloud synchronization, instant client-side search, and full offline PWA reliability.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <Lock className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>AES-256-GCM Vault</span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Every amount, category, and note is encrypted in your browser with Web Crypto.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <Wifi className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Offline-First Sync</span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Add, edit, search, and delete entries offline. Changes sync automatically online.
                </p>
              </div>
            </div>
          </div>

          {/* Right Auth / Vault Card */}
          <div className="lg:col-span-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
              {!user ? (
                <div className="space-y-6">
                  <div className="space-y-1.5">
                    <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
                      Sign in to VaultLedger
                    </h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      Sign in with your Google account to sync your encrypted ledger across devices.
                    </p>
                  </div>

                  {displayError && (
                    <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
                      {displayError}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleSignInClick()}
                    className="w-full min-h-[48px] inline-flex items-center justify-center gap-3 rounded-xl bg-slate-900 dark:bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="currentColor"
                        d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                      />
                    </svg>
                    <span>{submitting ? 'Signing in...' : 'Continue with Google'}</span>
                  </button>

                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    Google Sign-In authenticates your cloud storage slot. Your financial entries remain sealed by your private vault passphrase.
                  </p>
                </div>
              ) : loadingVault ? (
                <div className="py-10 text-center space-y-3">
                  <div className="w-8 h-8 mx-auto rounded-full border-2 border-emerald-500 border-t-transparent animate-spin" />
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Loading your encrypted vault metadata...
                  </p>
                </div>
              ) : !vault ? (
                <form onSubmit={(e) => void handleVaultSetupSubmit(e)} className="space-y-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
                        Create Your Vault Passphrase
                      </h2>
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Signed in as {user.email}. Set a passphrase to encrypt your data across all devices.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void onSignOut()}
                      title="Sign out"
                      className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                    </button>
                  </div>

                  {displayError && (
                    <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
                      {displayError}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label htmlFor="setup-passphrase" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                      Encryption Passphrase (min. 8 characters)
                    </label>
                    <div className="relative">
                      <input
                        id="setup-passphrase"
                        type={showPassphrase ? 'text' : 'password'}
                        value={passphrase}
                        onChange={(e) => setPassphrase(e.target.value)}
                        placeholder="Enter a strong passphrase"
                        required
                        minLength={8}
                        className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 pr-11 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassphrase(!showPassphrase)}
                        aria-label={showPassphrase ? 'Hide passphrase' : 'Show passphrase'}
                        className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showPassphrase ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="confirm-passphrase" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                      Confirm Passphrase
                    </label>
                    <input
                      id="confirm-passphrase"
                      type={showPassphrase ? 'text' : 'password'}
                      value={confirmPassphrase}
                      onChange={(e) => setConfirmPassphrase(e.target.value)}
                      placeholder="Re-enter passphrase"
                      required
                      minLength={8}
                      className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="default-currency" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                      Primary Currency
                    </label>
                    <select
                      id="default-currency"
                      value={currency}
                      onChange={(e) => setCurrency(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      {CURRENCIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <label className="flex items-center gap-3 text-sm text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberOnDevice}
                      onChange={(e) => setRememberOnDevice(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>Keep vault unlocked on this device for offline access</span>
                  </label>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>{submitting ? 'Generating AES-256 Key...' : 'Create Encrypted Vault'}</span>
                  </button>
                </form>
              ) : (
                <form onSubmit={(e) => void handleUnlockSubmit(e)} className="space-y-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
                        Unlock Encrypted Vault
                      </h2>
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Signed in as {vault.email}. Enter your passphrase to decrypt your ledger.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void onSignOut()}
                      title="Sign out"
                      className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      <LogOut className="w-4 h-4" />
                    </button>
                  </div>

                  {displayError && (
                    <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
                      {displayError}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label htmlFor="unlock-passphrase" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                      Vault Passphrase
                    </label>
                    <div className="relative">
                      <input
                        id="unlock-passphrase"
                        type={showPassphrase ? 'text' : 'password'}
                        value={passphrase}
                        onChange={(e) => setPassphrase(e.target.value)}
                        placeholder="Enter your vault passphrase"
                        required
                        autoFocus
                        className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 pr-11 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassphrase(!showPassphrase)}
                        aria-label={showPassphrase ? 'Hide passphrase' : 'Show passphrase'}
                        className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showPassphrase ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <label className="flex items-center gap-3 text-sm text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberOnDevice}
                      onChange={(e) => setRememberOnDevice(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>Keep vault unlocked on this device</span>
                  </label>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    <Lock className="w-4 h-4" />
                    <span>{submitting ? 'Decrypting Vault...' : 'Unlock Vault'}</span>
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
