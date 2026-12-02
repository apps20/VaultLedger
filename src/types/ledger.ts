export type EntryType = 'income' | 'expense';

export type ThemeMode = 'light' | 'dark' | 'system';

export type NavTab = 'ledger' | 'analytics' | 'settings';

export interface LedgerEntryPayload {
  title: string;
  amount: number;
  type: EntryType;
  category: string;
  date: string; // YYYY-MM-DD
  notes: string;
  currency: string;
}

export interface DecryptedEntry {
  id: string;
  ownerId: string;
  createdAtMs: number;
  updatedAtMs: number;
  hasPendingWrites: boolean;
  payload: LedgerEntryPayload;
}

export interface UserVaultDoc {
  uid: string;
  email: string;
  displayName: string;
  salt: string;
  wrappedKey: string;
  wrapIv: string;
  keyCheck: string;
  keyCheckIv: string;
  currency: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SharedEntryDoc {
  id: string;
  ownerId: string;
  entryId: string;
  ciphertext: string;
  iv: string;
  createdAtMs: number;
}

export const EXPENSE_CATEGORIES = [
  'Housing & Rent',
  'Groceries',
  'Dining & Coffee',
  'Utilities & Internet',
  'Transportation',
  'Healthcare',
  'Shopping',
  'Subscriptions',
  'Travel',
  'Education',
  'Other Expense',
] as const;

export const INCOME_CATEGORIES = [
  'Salary & Wages',
  'Freelance & Consulting',
  'Business Revenue',
  'Investments & Dividends',
  'Rental Income',
  'Refunds & Reimbursements',
  'Gifts & Bonuses',
  'Other Income',
] as const;

export const CURRENCIES = [
  { code: 'USD', symbol: '$', label: 'USD — US Dollar' },
  { code: 'EUR', symbol: '€', label: 'EUR — Euro' },
  { code: 'GBP', symbol: '£', label: 'GBP — British Pound' },
  { code: 'CAD', symbol: 'CA$', label: 'CAD — Canadian Dollar' },
  { code: 'AUD', symbol: 'A$', label: 'AUD — Australian Dollar' },
  { code: 'JPY', symbol: '¥', label: 'JPY — Japanese Yen' },
  { code: 'CHF', symbol: 'CHF ', label: 'CHF — Swiss Franc' },
  { code: 'INR', symbol: '₹', label: 'INR — Indian Rupee' },
] as const;

// Synchronized with firebase-blueprint.json schema constraints
export const BLUEPRINT_CONSTRAINTS = {
  idPattern: /^[a-zA-Z0-9_-]+$/,
  currencyPattern: /^[A-Z]{3}$/,
  maxDisplayNameLength: 100,
  maxCiphertextLength: 8192,
  maxTitleLength: 120,
  maxCategoryLength: 60,
  maxNotesLength: 600,
} as const;

export function formatCurrency(amount: number, currencyCode: string = 'USD'): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: currencyCode,
      minimumFractionDigits: currencyCode === 'JPY' ? 0 : 2,
      maximumFractionDigits: currencyCode === 'JPY' ? 0 : 2,
    }).format(amount);
  } catch {
    return `${currencyCode} ${amount.toFixed(2)}`;
  }
}

export function formatDisplayDate(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const dateObj = new Date(parts[0], parts[1] - 1, parts[2]);
  return dateObj.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
