import React, { useState } from 'react';
import { X, Link2, Copy, Check, Share2, Lock } from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { encryptForShareLink, generateSecureId } from '../lib/crypto';
import { formatCurrency, formatDisplayDate, type DecryptedEntry } from '../types/ledger';

interface ShareModalProps {
  entry: DecryptedEntry | null;
  ownerUid: string;
  ownerName?: string;
  onClose: () => void;
}

export const ShareModal: React.FC<ShareModalProps> = ({
  entry,
  ownerUid,
  ownerName,
  onClose,
}) => {
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!entry) return null;

  const formattedAmount = formatCurrency(entry.payload.amount, entry.payload.currency);
  const textSummary = [
    `${entry.payload.type === 'income' ? 'Income' : 'Expense'}: ${entry.payload.title}`,
    `Amount: ${entry.payload.type === 'income' ? '+' : '-'}${formattedAmount}`,
    `Category: ${entry.payload.category}`,
    `Date: ${formatDisplayDate(entry.payload.date)}`,
    entry.payload.notes ? `Notes: ${entry.payload.notes}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const handleCreateEncryptedLink = async () => {
    setError(null);
    setCreating(true);
    try {
      const { ciphertext, iv, keyFragment } = await encryptForShareLink(entry.payload, ownerName);
      const shareId = generateSecureId(24);
      const path = `sharedEntries/${shareId}`;

      try {
        await setDoc(doc(db, 'sharedEntries', shareId), {
          ownerId: ownerUid,
          entryId: entry.id,
          ciphertext,
          iv,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }

      const url = `${window.location.origin}/?share=${encodeURIComponent(shareId)}#key=${keyFragment}`;
      setShareUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create encrypted share link.');
    } finally {
      setCreating(false);
    }
  };

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleCopySummary = async () => {
    await navigator.clipboard.writeText(textSummary);
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2000);
  };

  const handleNativeShare = async () => {
    if (!navigator.share) return;
    try {
      await navigator.share({
        title: `VaultLedger: ${entry.payload.title}`,
        text: shareUrl ? `${entry.payload.title} (${formattedAmount})` : textSummary,
        url: shareUrl ?? undefined,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/50 backdrop-blur-sm p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
    >
      <div className="w-full md:max-w-md rounded-t-3xl md:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto md:hidden" />

        <div className="flex items-center justify-between">
          <h2 id="share-modal-title" className="text-lg font-semibold text-slate-900 dark:text-white">
            Share Entry
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-1">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              {entry.payload.title}
            </span>
            <span
              className={`font-mono tabular-nums text-sm font-semibold shrink-0 ${
                entry.payload.type === 'income'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {entry.payload.type === 'income' ? '+' : '-'}
              {formattedAmount}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {entry.payload.category} · {formatDisplayDate(entry.payload.date)}
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-sm text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="space-y-3">
          {!shareUrl ? (
            <button
              type="button"
              disabled={creating}
              onClick={() => void handleCreateEncryptedLink()}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Link2 className="w-4 h-4" />
              <span>{creating ? 'Encrypting Snapshot...' : 'Create Encrypted Share Link'}</span>
            </button>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>Decryption key is embedded in the URL fragment and never sent to servers.</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={shareUrl}
                  aria-label="Encrypted share URL"
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 font-mono text-xs text-slate-700 dark:text-slate-300"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 dark:bg-emerald-600 px-3.5 text-xs font-medium text-white hover:bg-slate-800 dark:hover:bg-emerald-500 transition-colors cursor-pointer shrink-0"
                >
                  {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedLink ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void handleCopySummary()}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              {copiedSummary ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
              <span>{copiedSummary ? 'Summary Copied' : 'Copy Summary'}</span>
            </button>

            {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
              <button
                type="button"
                onClick={() => void handleNativeShare()}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                <span>Device Share</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
