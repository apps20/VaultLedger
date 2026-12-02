import React, { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { ShieldCheck, ArrowLeft, ArrowDownLeft, ArrowUpRight, AlertCircle, Lock } from 'lucide-react';
import { db } from '../lib/firebase';
import { decryptFromShareLink } from '../lib/crypto';
import { formatCurrency, formatDisplayDate, type LedgerEntryPayload } from '../types/ledger';

interface SharedReceiptViewProps {
  shareId: string;
  keyFragment: string;
  onExit: () => void;
}

export const SharedReceiptView: React.FC<SharedReceiptViewProps> = ({
  shareId,
  keyFragment,
  onExit,
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<(LedgerEntryPayload & { sharedBy?: string }) | null>(null);

  useEffect(() => {
    let active = true;
    async function loadShare() {
      setLoading(true);
      setError(null);
      if (!keyFragment) {
        setError('Missing decryption key in URL fragment.');
        setLoading(false);
        return;
      }
      try {
        const snap = await getDoc(doc(db, 'sharedEntries', shareId));
        if (!snap.exists()) {
          throw new Error('This shared entry link has expired or been revoked by its owner.');
        }
        const docData = snap.data() as { ciphertext: string; iv: string };
        const decrypted = await decryptFromShareLink(docData.ciphertext, docData.iv, keyFragment);
        if (active) {
          setData(decrypted);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to decrypt shared entry. The link may be invalid or revoked.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadShare();
    return () => {
      active = false;
    };
  }, [shareId, keyFragment]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="flex items-center justify-between gap-8 px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-slate-900 dark:bg-emerald-500/15 border border-slate-800 dark:border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <span className="text-lg font-bold tracking-tight">VaultLedger</span>
        </div>

        <button
          type="button"
          onClick={onExit}
          className="min-h-[40px] inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 dark:hover:bg-emerald-500 transition-colors cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Open My Ledger</span>
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
          {loading ? (
            <div className="py-12 text-center space-y-3">
              <div className="w-8 h-8 mx-auto rounded-full border-2 border-emerald-500 border-t-transparent animate-spin" />
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Decrypting shared entry locally...
              </p>
            </div>
          ) : error || !data ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2.5 text-rose-600 dark:text-rose-400">
                <AlertCircle className="w-5 h-5 shrink-0" />
                <h1 className="text-lg font-semibold">Unable to Open Shared Entry</h1>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {error || 'Shared snapshot could not be loaded.'}
              </p>
              <button
                type="button"
                onClick={onExit}
                className="w-full min-h-[44px] rounded-xl bg-slate-900 dark:bg-emerald-600 py-2.5 text-sm font-medium text-white hover:bg-slate-800 dark:hover:bg-emerald-500 transition-colors cursor-pointer"
              >
                Go to VaultLedger
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>End-to-End Encrypted Shared Snapshot</span>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                  {data.type === 'income' ? (
                    <ArrowDownLeft className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <ArrowUpRight className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  )}
                  <span>{data.type === 'income' ? 'Income' : 'Expense'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{data.category}</span>
                </div>

                <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                  {data.title}
                </h1>

                <p
                  className={`font-mono tabular-nums text-3xl font-bold ${
                    data.type === 'income'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {data.type === 'income' ? '+' : '-'}
                  {formatCurrency(data.amount, data.currency)}
                </p>
              </div>

              <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2.5 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Date</span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatDisplayDate(data.date)}
                  </span>
                </div>
                {data.sharedBy && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Shared by</span>
                    <span className="text-slate-900 dark:text-slate-100">{data.sharedBy}</span>
                  </div>
                )}
                {data.notes && (
                  <div className="pt-2 space-y-1">
                    <span className="block text-slate-500 dark:text-slate-400 text-xs">Notes</span>
                    <p className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 text-sm text-slate-700 dark:text-slate-300">
                      {data.notes}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
