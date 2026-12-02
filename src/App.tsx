import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ShieldCheck,
  Plus,
  Search,
  Sun,
  Moon,
  ArrowDownLeft,
  ArrowUpRight,
  Pencil,
  Trash2,
  Share2,
  BookOpen,
  BarChart3,
  Settings,
  Lock,
  X,
  Clock,
} from 'lucide-react';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './lib/firebase';
import {
  clearCachedMasterKey,
  createVaultKeyMaterial,
  decryptEntryPayload,
  encryptEntryPayload,
  generateSecureId,
  getCachedMasterKey,
  rotateVaultPassphrase,
  saveCachedMasterKey,
  unlockVaultKeyMaterial,
} from './lib/crypto';
import { useTheme } from './hooks/useTheme';
import {
  BLUEPRINT_CONSTRAINTS,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  formatCurrency,
  formatDisplayDate,
  type DecryptedEntry,
  type EntryType,
  type LedgerEntryPayload,
  type NavTab,
  type UserVaultDoc,
} from './types/ledger';
import { AuthAndVaultGate } from './components/AuthAndVaultGate';
import { EntryModal } from './components/EntryModal';
import { ShareModal } from './components/ShareModal';
import { DeleteConfirmModal } from './components/DeleteConfirmModal';
import { AnalyticsView } from './components/AnalyticsView';
import { SettingsView } from './components/SettingsView';
import { SharedReceiptView } from './components/SharedReceiptView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';

type PeriodFilter = 'all' | 'month' | '30d';
type SortOption = 'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc';

function parseShareFromUrl(): { shareId: string; keyFragment: string } | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const shareId = params.get('share');
  if (!shareId) return null;
  const hash = window.location.hash.replace(/^#/, '');
  const hashParams = new URLSearchParams(hash);
  const keyFragment = hashParams.get('key') || '';
  return { shareId, keyFragment };
}

export default function App() {
  const { theme, setTheme, isDark, toggleDark } = useTheme();

  const [sharedRoute, setSharedRoute] = useState<{ shareId: string; keyFragment: string } | null>(
    () => parseShareFromUrl()
  );

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [vault, setVault] = useState<UserVaultDoc | null>(null);
  const [loadingVault, setLoadingVault] = useState(false);
  const [masterKey, setMasterKey] = useState<CryptoKey | null>(null);

  const [entries, setEntries] = useState<DecryptedEntry[]>([]);
  const [loadingEntries, setLoadingEntries] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('ledger');
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | EntryType>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('date-desc');

  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<DecryptedEntry | null>(null);
  const [sharingEntry, setSharingEntry] = useState<DecryptedEntry | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<DecryptedEntry | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setVault(null);
        setMasterKey(null);
        setEntries([]);
      }
    });
    return () => unsub();
  }, []);

  // Load user's vault metadata from Firestore (cached offline via IndexedDB persistence)
  useEffect(() => {
    if (!user) return;
    setLoadingVault(true);
    const vaultRef = doc(db, 'users', user.uid);

    const unsub = onSnapshot(
      vaultRef,
      async (snap) => {
        if (snap.exists()) {
          const data = snap.data() as UserVaultDoc;
          setVault(data);
          // Attempt auto-unlock from IndexedDB non-extractable key cache
          const cached = await getCachedMasterKey(user.uid);
          if (cached) {
            setMasterKey((prev) => prev ?? cached);
          }
        } else {
          setVault(null);
        }
        setLoadingVault(false);
      },
      (err) => {
        setLoadingVault(false);
        handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
      }
    );

    return () => unsub();
  }, [user]);

  // Listen & decrypt ledger entries when unlocked
  useEffect(() => {
    if (!user || !vault || !masterKey) {
      setEntries([]);
      return;
    }

    setLoadingEntries(true);
    const entriesQuery = query(
      collection(db, 'users', user.uid, 'entries'),
      where('ownerId', '==', user.uid)
    );

    const unsub = onSnapshot(
      entriesQuery,
      { includeMetadataChanges: true },
      async (snap) => {
        const decryptedList: DecryptedEntry[] = [];
        for (const docSnap of snap.docs) {
          const raw = docSnap.data() as {
            ownerId: string;
            ciphertext: string;
            iv: string;
            keyVersion: number;
            createdAt?: { toMillis?: () => number };
            updatedAt?: { toMillis?: () => number };
          };
          try {
            const payload = await decryptEntryPayload(masterKey, raw.ciphertext, raw.iv);
            decryptedList.push({
              id: docSnap.id,
              ownerId: raw.ownerId,
              createdAtMs: raw.createdAt?.toMillis ? raw.createdAt.toMillis() : Date.now(),
              updatedAtMs: raw.updatedAt?.toMillis ? raw.updatedAt.toMillis() : Date.now(),
              hasPendingWrites: docSnap.metadata.hasPendingWrites,
              payload,
            });
          } catch (err) {
            console.error(`Failed to decrypt entry ${docSnap.id}:`, err);
          }
        }
        setEntries(decryptedList);
        setLoadingEntries(false);
      },
      (err) => {
        setLoadingEntries(false);
        handleFirestoreError(err, OperationType.LIST, `users/${user.uid}/entries`);
      }
    );

    return () => unsub();
  }, [user, vault, masterKey]);

  const handleGoogleSignIn = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      setAuthError(msg);
      throw err;
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    if (user) {
      await clearCachedMasterKey(user.uid);
    }
    setMasterKey(null);
    setEntries([]);
    await signOut(auth);
  }, [user]);

  const handleCreateVault = useCallback(
    async (passphrase: string, currency: string, rememberOnDevice: boolean) => {
      if (!user) return;
      const material = await createVaultKeyMaterial(passphrase);
      const safeName = (user.displayName || user.email?.split('@')[0] || 'Vault User').slice(
        0,
        BLUEPRINT_CONSTRAINTS.maxDisplayNameLength
      );
      const safeEmail = (user.email || '').slice(0, 254);

      const path = `users/${user.uid}`;
      try {
        await setDoc(doc(db, 'users', user.uid), {
          uid: user.uid,
          email: safeEmail,
          displayName: safeName,
          salt: material.salt,
          wrappedKey: material.wrappedKey,
          wrapIv: material.wrapIv,
          keyCheck: material.keyCheck,
          keyCheckIv: material.keyCheckIv,
          currency,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }

      if (rememberOnDevice) {
        await saveCachedMasterKey(user.uid, material.masterKey);
      } else {
        await clearCachedMasterKey(user.uid);
      }
      setMasterKey(material.masterKey);
    },
    [user]
  );

  const handleUnlockVault = useCallback(
    async (passphrase: string, rememberOnDevice: boolean) => {
      if (!user || !vault) return;
      const key = await unlockVaultKeyMaterial(passphrase, vault);
      if (rememberOnDevice) {
        await saveCachedMasterKey(user.uid, key);
      } else {
        await clearCachedMasterKey(user.uid);
      }
      setMasterKey(key);
    },
    [user, vault]
  );

  const handleLockVault = useCallback(async () => {
    if (user) {
      await clearCachedMasterKey(user.uid);
    }
    setMasterKey(null);
    setEntries([]);
  }, [user]);

  const handleChangeCurrency = useCallback(
    async (currency: string) => {
      if (!user) return;
      const path = `users/${user.uid}`;
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          currency,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [user]
  );

  const handleRotatePassphrase = useCallback(
    async (currentPass: string, newPass: string) => {
      if (!user || !vault) return;
      const rotated = await rotateVaultPassphrase(currentPass, newPass, vault);
      const path = `users/${user.uid}`;
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          salt: rotated.salt,
          wrappedKey: rotated.wrappedKey,
          wrapIv: rotated.wrapIv,
          keyCheck: rotated.keyCheck,
          keyCheckIv: rotated.keyCheckIv,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
      await saveCachedMasterKey(user.uid, rotated.masterKey);
      setMasterKey(rotated.masterKey);
    },
    [user, vault]
  );

  const handleSaveEntry = useCallback(
    async (payload: LedgerEntryPayload, editingId?: string) => {
      if (!user || !masterKey) return;
      const { ciphertext, iv } = await encryptEntryPayload(masterKey, payload);

      if (editingId) {
        const path = `users/${user.uid}/entries/${editingId}`;
        try {
          await updateDoc(doc(db, 'users', user.uid, 'entries', editingId), {
            ciphertext,
            iv,
            keyVersion: 1,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      } else {
        const entryId = generateSecureId(20);
        const path = `users/${user.uid}/entries/${entryId}`;
        try {
          await setDoc(doc(db, 'users', user.uid, 'entries', entryId), {
            ownerId: user.uid,
            ciphertext,
            iv,
            keyVersion: 1,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }
    },
    [user, masterKey]
  );

  const handleConfirmDelete = useCallback(async () => {
    if (!user || !deletingEntry) return;
    setIsDeleting(true);
    const path = `users/${user.uid}/entries/${deletingEntry.id}`;
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'entries', deletingEntry.id));
      setDeletingEntry(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    } finally {
      setIsDeleting(false);
    }
  }, [user, deletingEntry]);

  // Period filtering & KPI math
  const periodEntries = useMemo(() => {
    if (periodFilter === 'all') return entries;
    const now = new Date();
    const currentMonthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    return entries.filter((e) => {
      if (periodFilter === 'month') {
        return e.payload.date.startsWith(currentMonthPrefix);
      }
      return e.payload.date >= thirtyDaysAgo;
    });
  }, [entries, periodFilter]);

  const kpis = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const e of periodEntries) {
      if (e.payload.type === 'income') income += e.payload.amount;
      else expense += e.payload.amount;
    }
    return {
      income,
      expense,
      net: income - expense,
      count: periodEntries.length,
    };
  }, [periodEntries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const result = periodEntries.filter((e) => {
      if (typeFilter !== 'all' && e.payload.type !== typeFilter) return false;
      if (categoryFilter !== 'all' && e.payload.category !== categoryFilter) return false;
      if (q) {
        const haystack = [
          e.payload.title,
          e.payload.category,
          e.payload.notes,
          e.payload.date,
          String(e.payload.amount),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    result.sort((a, b) => {
      if (sortBy === 'date-desc') {
        return b.payload.date.localeCompare(a.payload.date) || b.updatedAtMs - a.updatedAtMs;
      }
      if (sortBy === 'date-asc') {
        return a.payload.date.localeCompare(b.payload.date) || a.updatedAtMs - b.updatedAtMs;
      }
      if (sortBy === 'amount-desc') {
        return b.payload.amount - a.payload.amount;
      }
      return a.payload.amount - b.payload.amount;
    });

    return result;
  }, [periodEntries, searchQuery, typeFilter, categoryFilter, sortBy]);

  const availableCategories = useMemo(() => {
    if (typeFilter === 'income') return [...INCOME_CATEGORIES];
    if (typeFilter === 'expense') return [...EXPENSE_CATEGORIES];
    return [...INCOME_CATEGORIES, ...EXPENSE_CATEGORIES];
  }, [typeFilter]);

  const pendingSyncCount = useMemo(
    () => entries.filter((e) => e.hasPendingWrites).length,
    [entries]
  );

  // Shared entry view takes precedence if URL has ?share=
  if (sharedRoute) {
    return (
      <>
        <SharedReceiptView
          shareId={sharedRoute.shareId}
          keyFragment={sharedRoute.keyFragment}
          onExit={() => {
            window.history.replaceState({}, '', '/');
            setSharedRoute(null);
          }}
        />
        <OfflineIndicator />
      </>
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="w-8 h-8 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin" />
      </div>
    );
  }

  if (!user || !vault || !masterKey) {
    return (
      <>
        <AuthAndVaultGate
          user={user}
          vault={vault}
          loadingVault={loadingVault}
          onGoogleSignIn={handleGoogleSignIn}
          onSignOut={handleSignOut}
          onCreateVault={handleCreateVault}
          onUnlockVault={handleUnlockVault}
          isDark={isDark}
          onToggleTheme={toggleDark}
          authError={authError}
        />
        <OfflineIndicator />
      </>
    );
  }

  const primaryCurrency = vault.currency || 'USD';

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-20 md:pb-0">
      {/* Desktop & Mobile Top Navigation Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800/80 bg-white/90 dark:bg-slate-950/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('ledger')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <div className="w-8 h-8 rounded-lg bg-slate-900 dark:bg-emerald-500/15 border border-slate-800 dark:border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <span className="text-lg font-bold tracking-tight">VaultLedger</span>
          </button>

          {/* Zone 2: Desktop Single-Line Navigation Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {(
              [
                { id: 'ledger', label: 'Ledger' },
                { id: 'analytics', label: 'Analytics' },
                { id: 'settings', label: 'Settings' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === tab.id
                    ? 'text-slate-900 dark:text-white underline underline-offset-8 decoration-2 decoration-emerald-500'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Actions */}
          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton />

            <button
              type="button"
              onClick={toggleDark}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => void handleLockVault()}
              title="Lock Vault"
              aria-label="Lock Vault"
              className="hidden sm:inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Lock className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingEntry(null);
                setEntryModalOpen(true);
              }}
              className="hidden md:inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Entry</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {activeTab === 'ledger' && (
          <>
            {/* Header & Period Switcher */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Personal Ledger
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Encrypted locally with AES-256-GCM
                  {pendingSyncCount > 0 ? ` · ${pendingSyncCount} pending cloud sync` : ' · Synced'}
                </p>
              </div>

              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 self-start">
                {(
                  [
                    { id: 'all', label: 'All Time' },
                    { id: 'month', label: 'This Month' },
                    { id: '30d', label: '30 Days' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPeriodFilter(p.id)}
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      periodFilter === p.id
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 3-Column KPI Summary Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-1">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Net Balance
                </span>
                <p
                  className={`font-mono tabular-nums text-2xl sm:text-3xl font-bold tracking-tight ${
                    kpis.net >= 0
                      ? 'text-slate-900 dark:text-white'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {kpis.net >= 0 ? '' : '-'}
                  {formatCurrency(Math.abs(kpis.net), primaryCurrency)}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {kpis.count} {kpis.count === 1 ? 'transaction' : 'transactions'}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-1">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                  <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  Total Income
                </span>
                <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400">
                  +{formatCurrency(kpis.income, primaryCurrency)}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Recorded inflows
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-1">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                  <ArrowUpRight className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                  Total Expenses
                </span>
                <p className="font-mono tabular-nums text-2xl sm:text-3xl font-bold tracking-tight text-rose-600 dark:text-rose-400">
                  -{formatCurrency(kpis.expense, primaryCurrency)}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Recorded outflows
                </p>
              </div>
            </div>

            {/* Search & Filter Toolbar */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex flex-col lg:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search description, category, notes, or amount..."
                    aria-label="Search entries"
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-10 pr-9 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80">
                    {(['all', 'income', 'expense'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          setTypeFilter(t);
                          setCategoryFilter('all');
                        }}
                        className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          typeFilter === t
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>

                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    aria-label="Filter by category"
                    className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="all">All Categories</option>
                    {availableCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>

                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortOption)}
                    aria-label="Sort entries"
                    className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="date-desc">Newest First</option>
                    <option value="date-asc">Oldest First</option>
                    <option value="amount-desc">Highest Amount</option>
                    <option value="amount-asc">Lowest Amount</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Ledger Entries List / Table */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              {loadingEntries ? (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {[1, 2, 3, 4].map((row) => (
                    <div key={row} className="p-4 sm:px-6 flex items-center justify-between gap-4">
                      <div className="space-y-2 flex-1">
                        <div className="h-4 w-44 rounded bg-slate-200 dark:bg-slate-800" />
                        <div className="h-3 w-32 rounded bg-slate-100 dark:bg-slate-800/60" />
                      </div>
                      <div className="h-5 w-24 rounded bg-slate-200 dark:bg-slate-800" />
                    </div>
                  ))}
                </div>
              ) : filteredEntries.length === 0 ? (
                <div className="p-10 sm:p-14 text-center space-y-3">
                  <BookOpen className="w-8 h-8 mx-auto text-slate-400" />
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    {entries.length === 0 ? 'Your encrypted ledger is empty' : 'No matching entries'}
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    {entries.length === 0
                      ? 'Add your first income or expense entry. It will be encrypted on this device and synced across all your devices.'
                      : 'Try clearing your search query or adjusting the active filters.'}
                  </p>
                  {entries.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingEntry(null);
                        setEntryModalOpen(true);
                      }}
                      className="mt-2 min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Add First Entry</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setTypeFilter('all');
                        setCategoryFilter('all');
                        setPeriodFilter('all');
                      }}
                      className="mt-2 min-h-[44px] inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      Reset Filters
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                          <th className="py-3.5 px-6">Description</th>
                          <th className="py-3.5 px-4">Category</th>
                          <th className="py-3.5 px-4">Date</th>
                          <th className="py-3.5 px-4 text-right">Amount</th>
                          <th className="py-3.5 px-6 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70 text-sm">
                        {filteredEntries.map((entry) => {
                          const isIncome = entry.payload.type === 'income';
                          return (
                            <tr
                              key={entry.id}
                              className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                            >
                              <td className="py-3.5 px-6">
                                <div className="flex items-center gap-3">
                                  <div
                                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                      isIncome
                                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                        : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                                    }`}
                                  >
                                    {isIncome ? (
                                      <ArrowDownLeft className="w-4 h-4" />
                                    ) : (
                                      <ArrowUpRight className="w-4 h-4" />
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-xs flex items-center gap-2">
                                      <span className="truncate">{entry.payload.title}</span>
                                      {entry.hasPendingWrites && (
                                        <span title="Saved locally, awaiting sync">
                                          <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                        </span>
                                      )}
                                    </div>
                                    {entry.payload.notes && (
                                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-xs">
                                        {entry.payload.notes}
                                      </p>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                {entry.payload.category}
                              </td>
                              <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                {formatDisplayDate(entry.payload.date)}
                              </td>
                              <td
                                className={`py-3.5 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                                  isIncome
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {isIncome ? '+' : '-'}
                                {formatCurrency(entry.payload.amount, entry.payload.currency)}
                              </td>
                              <td className="py-3.5 px-6 text-right whitespace-nowrap">
                                <div className="inline-flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setSharingEntry(entry)}
                                    aria-label={`Share ${entry.payload.title}`}
                                    title="Share entry"
                                    className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                  >
                                    <Share2 className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingEntry(entry);
                                      setEntryModalOpen(true);
                                    }}
                                    aria-label={`Edit ${entry.payload.title}`}
                                    title="Edit entry"
                                    className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                  >
                                    <Pencil className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeletingEntry(entry)}
                                    aria-label={`Delete ${entry.payload.title}`}
                                    title="Delete entry"
                                    className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Touch List */}
                  <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
                    {filteredEntries.map((entry) => {
                      const isIncome = entry.payload.type === 'income';
                      return (
                        <div key={entry.id} className="p-4 space-y-2.5">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-3 min-w-0">
                              <div
                                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                                  isIncome
                                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                    : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {isIncome ? (
                                  <ArrowDownLeft className="w-4 h-4" />
                                ) : (
                                  <ArrowUpRight className="w-4 h-4" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                                  {entry.payload.title}
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  {entry.payload.category} · {formatDisplayDate(entry.payload.date)}
                                </p>
                              </div>
                            </div>

                            <span
                              className={`font-mono tabular-nums text-sm font-bold shrink-0 ${
                                isIncome
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {isIncome ? '+' : '-'}
                              {formatCurrency(entry.payload.amount, entry.payload.currency)}
                            </span>
                          </div>

                          {entry.payload.notes && (
                            <p className="text-xs text-slate-500 dark:text-slate-400 pl-12">
                              {entry.payload.notes}
                            </p>
                          )}

                          <div className="flex items-center justify-end gap-1 pl-12">
                            <button
                              type="button"
                              onClick={() => setSharingEntry(entry)}
                              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Share2 className="w-4 h-4" />
                              <span>Share</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingEntry(entry);
                                setEntryModalOpen(true);
                              }}
                              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingEntry(entry)}
                              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                              <span>Delete</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </>
        )}

        {activeTab === 'analytics' && (
          <div className="space-y-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Cashflow Analytics
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Computed locally in your browser from decrypted entries
              </p>
            </div>
            <AnalyticsView entries={entries} primaryCurrency={primaryCurrency} />
          </div>
        )}

        {activeTab === 'settings' && (
          <div className="space-y-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Settings &amp; Security
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Manage theme, encryption keys, shared links, and offline exports
              </p>
            </div>
            <SettingsView
              vault={vault}
              entries={entries}
              theme={theme}
              onChangeTheme={setTheme}
              onChangeCurrency={handleChangeCurrency}
              onRotatePassphrase={handleRotatePassphrase}
              onLockVault={handleLockVault}
              onSignOut={handleSignOut}
            />
          </div>
        )}
      </main>

      {/* Mobile Fixed Bottom Thumb-Zone Navigation Bar (<= 64px height) */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-16 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md grid grid-cols-4 items-center"
      >
        <button
          type="button"
          onClick={() => setActiveTab('ledger')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
            activeTab === 'ledger'
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <BookOpen className="w-5 h-5" />
          <span>Ledger</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('analytics')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
            activeTab === 'analytics'
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <BarChart3 className="w-5 h-5" />
          <span>Analytics</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setEditingEntry(null);
            setEntryModalOpen(true);
          }}
          className="h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 cursor-pointer"
        >
          <Plus className="w-5 h-5" />
          <span>Add</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
            activeTab === 'settings'
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Settings className="w-5 h-5" />
          <span>Settings</span>
        </button>
      </nav>

      {/* Modals */}
      <EntryModal
        isOpen={entryModalOpen}
        editingEntry={editingEntry}
        defaultCurrency={primaryCurrency}
        onClose={() => {
          setEntryModalOpen(false);
          setEditingEntry(null);
        }}
        onSave={handleSaveEntry}
      />

      <ShareModal
        entry={sharingEntry}
        ownerUid={user.uid}
        ownerName={vault.displayName}
        onClose={() => setSharingEntry(null)}
      />

      <DeleteConfirmModal
        entry={deletingEntry}
        deleting={isDeleting}
        onCancel={() => setDeletingEntry(null)}
        onConfirm={handleConfirmDelete}
      />

      <OfflineIndicator />
    </div>
  );
}
