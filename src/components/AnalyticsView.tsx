import React, { useMemo, useState } from 'react';
import { formatCurrency, type DecryptedEntry } from '../types/ledger';
import { TrendingUp, ArrowDownLeft, ArrowUpRight } from 'lucide-react';

interface AnalyticsViewProps {
  entries: DecryptedEntry[];
  primaryCurrency: string;
}

interface MonthBucket {
  key: string;
  label: string;
  income: number;
  expense: number;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({ entries, primaryCurrency }) => {
  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);

  const summary = useMemo(() => {
    let totalIncome = 0;
    let totalExpense = 0;
    const expenseByCategory = new Map<string, number>();
    const incomeByCategory = new Map<string, number>();
    const monthMap = new Map<string, MonthBucket>();

    // Seed last 6 months cleanly
    const now = new Date();
    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString(undefined, { month: 'short' });
      monthMap.set(key, { key, label, income: 0, expense: 0 });
    }

    for (const entry of entries) {
      const { type, amount, category, date } = entry.payload;
      const monthKey = date.slice(0, 7);
      const bucket = monthMap.get(monthKey);

      if (type === 'income') {
        totalIncome += amount;
        incomeByCategory.set(category, (incomeByCategory.get(category) ?? 0) + amount);
        if (bucket) bucket.income += amount;
      } else {
        totalExpense += amount;
        expenseByCategory.set(category, (expenseByCategory.get(category) ?? 0) + amount);
        if (bucket) bucket.expense += amount;
      }
    }

    const months = Array.from(monthMap.values());
    const maxMonthVal = Math.max(
      1,
      ...months.map((m) => Math.max(m.income, m.expense))
    );

    const sortCategories = (map: Map<string, number>, total: number) =>
      Array.from(map.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([name, value]) => ({
          name,
          value,
          percent: total > 0 ? Math.round((value / total) * 100) : 0,
        }));

    const savingsRate =
      totalIncome > 0 ? Math.round(((totalIncome - totalExpense) / totalIncome) * 100) : 0;

    return {
      totalIncome,
      totalExpense,
      net: totalIncome - totalExpense,
      savingsRate,
      months,
      maxMonthVal,
      expenseCategories: sortCategories(expenseByCategory, totalExpense),
      incomeCategories: sortCategories(incomeByCategory, totalIncome),
    };
  }, [entries]);

  if (entries.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
        <TrendingUp className="w-8 h-8 mx-auto text-slate-400" />
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          No Analytics Data Yet
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          Add income or expense entries to your encrypted ledger to view monthly cashflow trends and category breakdowns.
        </p>
      </div>
    );
  }

  const activeBucket =
    summary.months.find((m) => m.key === hoveredMonth) ??
    summary.months[summary.months.length - 1];

  return (
    <div className="space-y-6">
      {/* Top 3 KPI Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Net Cashflow</p>
          <p
            className={`font-mono tabular-nums text-2xl font-bold ${
              summary.net >= 0
                ? 'text-slate-900 dark:text-white'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {summary.net >= 0 ? '' : '-'}
            {formatCurrency(Math.abs(summary.net), primaryCurrency)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Across {entries.length} encrypted {entries.length === 1 ? 'entry' : 'entries'}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Savings Rate</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-emerald-600 dark:text-emerald-400">
            {summary.savingsRate}%
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Share of total income retained
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Top Expense Category</p>
          <p className="text-xl font-bold text-slate-900 dark:text-white truncate">
            {summary.expenseCategories[0]?.name ?? 'None'}
          </p>
          <p className="font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400">
            {summary.expenseCategories[0]
              ? `${formatCurrency(summary.expenseCategories[0].value, primaryCurrency)} (${summary.expenseCategories[0].percent}%)`
              : 'No expenses recorded'}
          </p>
        </div>
      </div>

      {/* 6-Month Cashflow Bar Chart */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              6-Month Cashflow
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {activeBucket.label}: Income {formatCurrency(activeBucket.income, primaryCurrency)} · Expenses{' '}
              {formatCurrency(activeBucket.expense, primaryCurrency)}
            </p>
          </div>

          <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
              Income
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />
              Expenses
            </span>
          </div>
        </div>

        <div className="grid grid-cols-6 gap-2 sm:gap-4 pt-2 items-end h-52">
          {summary.months.map((m) => {
            const incHeight = Math.max(4, Math.round((m.income / summary.maxMonthVal) * 140));
            const expHeight = Math.max(4, Math.round((m.expense / summary.maxMonthVal) * 140));
            const isSelected = activeBucket.key === m.key;

            return (
              <button
                key={m.key}
                type="button"
                onMouseEnter={() => setHoveredMonth(m.key)}
                onFocus={() => setHoveredMonth(m.key)}
                onClick={() => setHoveredMonth(m.key)}
                className={`flex flex-col items-center justify-end h-full rounded-xl p-2 transition-colors cursor-pointer ${
                  isSelected ? 'bg-slate-50 dark:bg-slate-800/60' : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                }`}
              >
                <div className="flex items-end gap-1.5 sm:gap-2 h-36">
                  <div
                    className="w-3.5 sm:w-5 rounded-t-md bg-emerald-500 transition-all"
                    style={{ height: `${m.income > 0 ? incHeight : 4}px`, opacity: m.income > 0 ? 1 : 0.2 }}
                  />
                  <div
                    className="w-3.5 sm:w-5 rounded-t-md bg-rose-500 transition-all"
                    style={{ height: `${m.expense > 0 ? expHeight : 4}px`, opacity: m.expense > 0 ? 1 : 0.2 }}
                  />
                </div>
                <span className="mt-2.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                  {m.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Category Breakdown Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white inline-flex items-center gap-2">
              <ArrowUpRight className="w-4 h-4 text-rose-500" />
              <span>Expenses by Category</span>
            </h3>
            <span className="font-mono tabular-nums text-sm font-semibold text-rose-600 dark:text-rose-400">
              {formatCurrency(summary.totalExpense, primaryCurrency)}
            </span>
          </div>

          {summary.expenseCategories.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-4">No expenses recorded yet.</p>
          ) : (
            <div className="space-y-3.5">
              {summary.expenseCategories.map((cat) => (
                <div key={cat.name} className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                      {cat.name}
                    </span>
                    <span className="font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 shrink-0">
                      {formatCurrency(cat.value, primaryCurrency)} · {cat.percent}%
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-rose-500"
                      style={{ width: `${Math.max(3, cat.percent)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white inline-flex items-center gap-2">
              <ArrowDownLeft className="w-4 h-4 text-emerald-500" />
              <span>Income by Category</span>
            </h3>
            <span className="font-mono tabular-nums text-sm font-semibold text-emerald-600 dark:text-emerald-400">
              {formatCurrency(summary.totalIncome, primaryCurrency)}
            </span>
          </div>

          {summary.incomeCategories.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-4">No income recorded yet.</p>
          ) : (
            <div className="space-y-3.5">
              {summary.incomeCategories.map((cat) => (
                <div key={cat.name} className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                      {cat.name}
                    </span>
                    <span className="font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 shrink-0">
                      {formatCurrency(cat.value, primaryCurrency)} · {cat.percent}%
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-500"
                      style={{ width: `${Math.max(3, cat.percent)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
