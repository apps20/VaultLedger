import React, { useEffect, useState } from 'react';
import {
  Sun,
  Moon,
  Monitor,
  Lock,
  KeyRound,
  Download,
  Trash2,
  LogOut,
  Check,
  Link2,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  CURRENCIES,
  type DecryptedEntry,
  type SharedEntryDoc,
  type ThemeMode,
  type UserVaultDoc,
} from '../types/ledger';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  vault: UserVaultDoc;
  entries: DecryptedEntry[];
  theme: ThemeMode;
  onChangeTheme: (mode: ThemeMode) => void;
  onChangeCurrency: (currency: string) => Promise<void>;
  onRotatePassphrase: (currentPass: string, newPass: string) => Promise<void>;
  onLockVault: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  vault,
  entries,
  theme,
  onChangeTheme,
  onChangeCurrency,
  onRotatePassphrase,
  onLockVault,
  onSignOut,
}) => {
  const [currency, setCurrency] = useState(vault.currency);
  const [savingCurrency, setSavingCurrency] = useState(false);
  const [currencySaved, setCurrencySaved] = useState(false);

  const [currentPass, setCurrentPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmNewPass, setConfirmNewPass] = useState('');
  const [rotating, setRotating] = useState(false);
  const [rotateError, setRotateError] = useState<string | null>(null);
  const [rotateSuccess, setRotateSuccess] = useState(false);

  const [sharedLinks, setSharedLinks] = useState<SharedEntryDoc[]>([]);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  useEffect(() => {
    setCurrency(vault.currency);
  }, [vault.currency]);

  useEffect(() => {
    const q = query(collection(db, 'sharedEntries'), where('ownerId', '==', vault.uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const docs: SharedEntryDoc[] = snap.docs.map((d) => {
          const data = d.data() as {
            ownerId: string;
            entryId: string;
            ciphertext: string;
            iv: string;
            createdAt?: { toMillis?: () => number };
          };
          return {
            id: d.id,
            ownerId: data.ownerId,
            entryId: data.entryId,
            ciphertext: data.ciphertext,
            iv: data.iv,
            createdAtMs: data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now(),
          };
        });
        docs.sort((a, b) => b.createdAtMs - a.createdAtMs);
        setSharedLinks(docs);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'sharedEntries');
      }
    );
    return () => unsub();
  }, [vault.uid]);

  const handleCurrencyChange = async (next: string) => {
    setCurrency(next);
    setSavingCurrency(true);
    setCurrencySaved(false);
    try {
      await onChangeCurrency(next);
      setCurrencySaved(true);
      setTimeout(() => setCurrencySaved(false), 2000);
    } finally {
      setSavingCurrency(false);
    }
  };

  const handleRotateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRotateError(null);
    setRotateSuccess(false);

    if (newPass.length < 8) {
      setRotateError('New passphrase must be at least 8 characters.');
      return;
    }
    if (newPass !== confirmNewPass) {
      setRotateError('New passphrases do not match.');
      return;
    }

    setRotating(true);
    try {
      await onRotatePassphrase(currentPass, newPass);
      setCurrentPass('');
      setNewPass('');
      setConfirmNewPass('');
      setRotateSuccess(true);
      setTimeout(() => setRotateSuccess(false), 3000);
    } catch (err) {
      setRotateError(err instanceof Error ? err.message : 'Unable to update passphrase.');
    } finally {
      setRotating(false);
    }
  };

  const handleRevokeShare = async (shareId: string) => {
    setRevokingId(shareId);
    try {
      await deleteDoc(doc(db, 'sharedEntries', shareId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `sharedEntries/${shareId}`);
    } finally {
      setRevokingId(null);
    }
  };

  const handleExportCSV = () => {
    const header = ['Date', 'Type', 'Title', 'Category', 'Amount', 'Currency', 'Notes'];
    const escapeCell = (val: string) => `"${val.replace(/"/g, '""')}"`;
    const rows = entries.map((e) => [
      e.payload.date,
      e.payload.type,
      escapeCell(e.payload.title),
      escapeCell(e.payload.category),
      e.payload.amount.toFixed(2),
      e.payload.currency,
      escapeCell(e.payload.notes || ''),
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `vaultledger-export-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-3xl space-y-6">
      {/* Appearance & Preferences */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Appearance &amp; Preferences
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Choose your display theme and default ledger currency.
          </p>
        </div>

        <div className="space-y-2">
          <span className="block text-xs font-medium text-slate-600 dark:text-slate-300">
            Color Theme
          </span>
          <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80">
            {(
              [
                { id: 'light', label: 'Light', icon: Sun },
                { id: 'dark', label: 'Dark', icon: Moon },
                { id: 'system', label: 'System', icon: Monitor },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => onChangeTheme(id)}
                className={`min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  theme === id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="settings-currency" className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Default Currency
            </label>
            {currencySaved && (
              <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                <Check className="w-3.5 h-3.5" /> Saved
              </span>
            )}
          </div>
          <select
            id="settings-currency"
            value={currency}
            disabled={savingCurrency}
            onChange={(e) => void handleCurrencyChange(e.target.value)}
            className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            {CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Encryption & Vault Security */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Encryption &amp; Account Security
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Signed in as {vault.email} · Client-side AES-256-GCM encryption active
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onLockVault()}
            className="min-h-[40px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Lock Vault Now</span>
          </button>
        </div>

        <form onSubmit={(e) => void handleRotateSubmit(e)} className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-3.5">
          <h3 className="text-sm font-medium text-slate-900 dark:text-white">
            Change Vault Passphrase
          </h3>

          {rotateError && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-sm text-rose-700 dark:text-rose-300">
              {rotateError}
            </div>
          )}
          {rotateSuccess && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-sm text-emerald-700 dark:text-emerald-300">
              Vault passphrase rotated successfully.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="password"
              value={currentPass}
              onChange={(e) => setCurrentPass(e.target.value)}
              placeholder="Current passphrase"
              required
              className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <input
              type="password"
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              placeholder="New passphrase (8+ chars)"
              required
              minLength={8}
              className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <input
              type="password"
              value={confirmNewPass}
              onChange={(e) => setConfirmNewPass(e.target.value)}
              placeholder="Confirm new passphrase"
              required
              minLength={8}
              className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <button
            type="submit"
            disabled={rotating}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-slate-900 dark:bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            <span>{rotating ? 'Re-wrapping Key...' : 'Update Passphrase'}</span>
          </button>
        </form>
      </section>

      {/* Active Shared Links */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Active Shared Links ({sharedLinks.length})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Revoking a link immediately removes its encrypted snapshot from the cloud.
          </p>
        </div>

        {sharedLinks.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            No active shared entry links.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {sharedLinks.map((share) => (
              <div key={share.id} className="py-3 flex items-center justify-between gap-4">
                <div className="min-w-0 flex items-center gap-2.5">
                  <Link2 className="w-4 h-4 text-slate-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="font-mono text-xs text-slate-700 dark:text-slate-200 truncate">
                      Share ID: {share.id}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Created {new Date(share.createdAtMs).toLocaleDateString()}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={revokingId === share.id}
                  onClick={() => void handleRevokeShare(share.id)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-900/60 px-3 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{revokingId === share.id ? 'Revoking...' : 'Revoke'}</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Data Portability, PWA Install & Sign Out */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          Data, Offline App &amp; Session
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            disabled={entries.length === 0}
            onClick={handleExportCSV}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV ({entries.length})</span>
          </button>

          <button
            type="button"
            onClick={() => void onSignOut()}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 dark:border-rose-900/60 px-4 py-2.5 text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>

        <PWAInstallButton variant="full" />
      </section>
    </div>
  );
};
