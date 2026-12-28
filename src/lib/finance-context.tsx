"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { format, getQuarter, getYear, parseISO } from "date-fns";
import { formatDate } from "@/lib/format";
import { settleClosing } from "@/lib/money";
import type { AccountSummary, BankTransaction } from "@/types/bank";
import {
  applyExclusions,
  computeRange,
  DEFAULT_TOGGLES,
  type CapitalToggles,
  inRange,
  isoDay,
  modelRowsOf,
  monthlyTotals,
  netRefunds,
  scopeCurrency,
  scopedAccounts,
  scopedRows,
  visibleAccounts,
  visibleRows,
  withholdTaxes,
  type DateRange,
  type PeriodId,
  type ScopeFilter,
} from "@/lib/analytics/dashboard";
import { autoStep, balanceSeries, bucketsOf, shiftDays, spanDays, type Span } from "@/lib/analytics/steps";
import { DEFAULT_FILTERS, isChosen, narrows, type Choice } from "@/lib/filters";
import { useFilterState } from "@/lib/use-filters";
import { periodStats } from "@/lib/analytics/coverage";
import { searchMatcher } from "@/lib/search";
import { merchantOf } from "@/lib/analytics/summary";
import { categoryShifts, quarterBasis, shiftMonths } from "@/lib/analytics/windows";
import { useCatalog } from "@/lib/catalog-context";
import { TAX_CATEGORIES } from "@/lib/categories";
import { useI18n } from "@/lib/i18n-context";
import { rateBetween } from "@/lib/currencies";

export { PERIOD_OPTIONS, type PeriodId } from "@/lib/analytics/dashboard";

export interface FinanceInput {
  accounts: AccountSummary[];
  transactions: BankTransaction[];
  ratesToPivot: Record<string, number>;
  displayCurrency: string;
  hasBusiness: boolean;
  capital?: CapitalToggles;
  isDemo: boolean;
}

/** Stable sortable quarter key (`2026-Q2`) plus a human label (`Q2 2026`). */
const quarterOf = (iso: string): { key: string; label: string } => {
  const date = parseISO(iso);
  const quarter = getQuarter(date);
  const year = getYear(date);
  return { key: `${year}-Q${quarter}`, label: `Q${quarter} ${year}` };
};

const sortByDate = (rows: BankTransaction[]): BankTransaction[] =>
  [...rows].sort((a, b) =>
    a.bookingDateISO === b.bookingDateISO ? a.order - b.order : a.bookingDateISO.localeCompare(b.bookingDateISO)
  );

export const safeDelta = (current: number, previous: number): number | null => {
  if (!Number.isFinite(previous) || previous === 0) return null;
  return (current - previous) / Math.abs(previous);
};

function useFinanceModel({ accounts: allAccounts, transactions: rawTransactions, ratesToPivot, displayCurrency, hasBusiness: savedHasBusiness, capital, isDemo }: FinanceInput) {
  const { t, categoryName } = useI18n();
  const { groupOf } = useCatalog();
  const { filters, update, jump } = useFilterState();
  const {
    period,
    from: customFrom,
    to: customTo,
    search: txSearch,
    categories: categoryFilter,
    excludeTransfers: excludeInternalTransfers,
    planned: includePlanned,
    taxes: deductTaxes,
  } = filters;
  // Which money counts: what is saved for the person, unless the address of this view says otherwise.
  const [chosenCapital, setChosenCapital] = useState<Partial<CapitalToggles>>({});
  const savedCapital = useMemo<CapitalToggles>(() => ({ ...DEFAULT_TOGGLES, ...capital, ...chosenCapital }), [capital, chosenCapital]);
  const includeInvestments = filters.investments ?? savedCapital.investments;
  const includeDebts = filters.debts ?? savedCapital.debts;
  const includeDeposits = filters.deposits ?? savedCapital.deposits;
  const saveCapital = (key: keyof CapitalToggles, value: boolean) => {
    setChosenCapital((current) => ({ ...current, [key]: value }));
    update({ [key]: null }, "replace");
    void fetch("/api/preferences", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ capital: { [key]: value } }),
    });
  };
  // Investment portfolios (e.g. XTB) are excluded from capital unless explicitly included.
  // Personal debts (what people owe me / I owe them) are part of capital unless switched off.
  const hasInvestmentAccounts = useMemo(() => allAccounts.some((account) => account.isInvestment), [allAccounts]);
  const hasDebtAccounts = useMemo(() => allAccounts.some((account) => account.isDebt), [allAccounts]);
  // Deposits are blocked money with only a promise of return, so they stay out of capital by default.
  const hasDepositAccounts = useMemo(() => allAccounts.some((account) => account.isDeposit), [allAccounts]);
  const accounts = useMemo(
    () => visibleAccounts(allAccounts, { investments: includeInvestments, debts: includeDebts, deposits: includeDeposits }),
    [allAccounts, includeInvestments, includeDebts, includeDeposits]
  );
  // Each toggle changes the whole model:
  // - investments ON = the portfolio is an account (capital), so money sent to it is an internal
  //   transfer, not spending. OFF = investing is a spending category.
  // - debts ON = debt accounts are part of capital. OFF = they are left out; money lent stays a
  //   transfer, not spending.
  // - deposits ON = a deposit is an account (capital). OFF = it is out of capital, but paying it is still
  //   not spending (the money is blocked, not consumed); only the part a landlord keeps is spending.
  // Every account's rows, including hidden ones: the Accounts tab shows each account whatever the toggles say.
  const modelRows = useMemo(
    () => modelRowsOf(rawTransactions, allAccounts, includeInvestments),
    [rawTransactions, allAccounts, includeInvestments]
  );
  const transactions = useMemo(() => visibleRows(modelRows, accounts, allAccounts), [modelRows, accounts, allAccounts]);
  // Saved per user; the local value makes the switch instant.
  const [baseCurrency, setLocalBaseCurrency] = useState<string>(displayCurrency);
  const setBaseCurrency = useCallback((next: string) => {
    setLocalBaseCurrency(next);
    void fetch("/api/preferences", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ displayCurrency: next }),
    });
  }, []);
  // «У мене є бізнес»: what was switched here, else what the server says.
  const [chosenHasBusiness, setChosenHasBusiness] = useState<boolean | null>(null);
  const hasBusiness = chosenHasBusiness ?? savedHasBusiness;
  const setHasBusiness = useCallback((next: boolean) => {
    setChosenHasBusiness(next);
    void fetch("/api/preferences", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hasBusiness: next }),
    });
  }, []);
  /** Multiplier from `currency` into the chosen base currency. */
  const rateToBase = useCallback(
    (currency: string): number => rateBetween(currency, baseCurrency, ratesToPivot),
    [ratesToPivot, baseCurrency]
  );
  /** Rates of the other account currencies expressed in the base currency (for the "converted" hint). */
  const ratesToBase = useMemo(() => {
    const currencies = new Set(allAccounts.map((account) => account.currency));
    currencies.delete(baseCurrency);
    return Object.fromEntries([...currencies].map((currency) => [currency, rateToBase(currency)]));
  }, [allAccounts, baseCurrency, rateToBase]);
  /** What each toggle adds to capital right now, in the base currency (shown next to the toggles). */
  const investmentsTotal = useMemo(
    () => allAccounts.filter((a) => a.isInvestment).reduce((sum, a) => sum + a.currentBalance * rateToBase(a.currency), 0),
    [allAccounts, rateToBase]
  );
  const depositsTotal = useMemo(
    () => allAccounts.filter((a) => a.isDeposit).reduce((sum, a) => sum + a.currentBalance * rateToBase(a.currency), 0),
    [allAccounts, rateToBase]
  );
  const debtsTotal = useMemo(
    () => allAccounts.filter((a) => a.isDebt).reduce((sum, a) => sum + a.currentBalance * rateToBase(a.currency), 0),
    [allAccounts, rateToBase]
  );
  const currencyOptions = useMemo(() => [...new Set(accounts.map((account) => account.currency))], [accounts]);
  // Empty without a business, so that no filter offers the split and none stays applied.
  const kindOptions = useMemo(() => (hasBusiness ? [...new Set(accounts.map((account) => account.kind))] : []), [accounts, hasBusiness]);

  // Accounts that no longer exist, or are hidden by a toggle, drop out of the choice.
  const accountFilter = useMemo<Choice>(() => {
    const { mode, names } = filters.accounts;
    const known = names.filter((id) => allAccounts.some((account) => account.id === id));
    return names.length && !known.length ? { mode: "except", names: [] } : { mode, names: known };
  }, [filters.accounts, allAccounts]);
  /** Null when no accounts are picked by name. */
  const selectedAccounts = useMemo(
    () => (narrows(accountFilter) ? accounts.filter((account) => isChosen(accountFilter, account.id)) : null),
    [accounts, accountFilter]
  );
  // Editing or deleting accounts can remove the last one of a picked currency or type.
  const selectedCurrency = currencyOptions.includes(filters.currency) ? filters.currency : "all";
  const selectedKind = kindOptions.find((kind) => kind === filters.kind) ?? "all";
  const [selectedQuarterKey, setSelectedQuarterKey] = useState<string | null>(null);
  // A fixed payment due every month even without income (e.g. social security), in the base currency.
  // It counts towards the runway when business taxes are netted out of income and so leave expenses.
  const [mandatoryMonthly, setMandatoryMonthly] = useState<number>(0);
  const selectedAccount = selectedAccounts?.length === 1 ? selectedAccounts[0] : null;

  const scope = useMemo<ScopeFilter>(
    () => ({ accounts: selectedAccounts, kind: selectedKind, currency: selectedCurrency }),
    [selectedAccounts, selectedKind, selectedCurrency]
  );
  const filteredAccounts = useMemo(() => scopedAccounts(accounts, scope), [accounts, scope]);

  const plannedCount = useMemo(() => transactions.filter((transaction) => transaction.isPlanned).length, [transactions]);

  const baseTransactions = useMemo(
    () => (includePlanned ? transactions : transactions.filter((transaction) => !transaction.isPlanned)),
    [includePlanned, transactions]
  );

  // Amounts are restated in the base currency unless the accounts in view share one.
  const ownCurrency = scopeCurrency(scope);
  const restateBase = ownCurrency === null;

  const scopedTransactions = useMemo(
    () => scopedRows(baseTransactions, scope, baseCurrency, ratesToPivot),
    [baseTransactions, scope, baseCurrency, ratesToPivot]
  );

  const maxDateISO = useMemo(
    () => scopedTransactions.reduce((max, transaction) => (transaction.bookingDateISO > max ? transaction.bookingDateISO : max), ""),
    [scopedTransactions]
  );

  const minDateISO = useMemo(
    () =>
      scopedTransactions.reduce(
        (min, transaction) => (min === "" || transaction.bookingDateISO < min ? transaction.bookingDateISO : min),
        ""
      ),
    [scopedTransactions]
  );

  const today = isoDay(new Date());
  /** Every month with a real payment in scope, newest first: the single months of the period list. */
  const dataMonths = useMemo(
    () => [...new Set(scopedTransactions.filter((row) => !row.isPlanned && row.bookingDateISO <= today).map((row) => row.monthKey))].sort().reverse(),
    [scopedTransactions, today]
  );
  const range = useMemo(
    () => computeRange(period, today, customFrom, customTo),
    [period, today, customFrom, customTo]
  );

  /** The newest real day in scope, when the chosen period has no rows at all; else null. */
  const emptySince = useMemo(() => {
    if (!range.start && !range.end) return null;
    if (inRange(scopedTransactions, range).length) return null;
    return (
      scopedTransactions.reduce(
        (max, row) => (!row.isPlanned && row.bookingDateISO <= today && row.bookingDateISO > max ? row.bookingDateISO : max),
        ""
      ) || null
    );
  }, [scopedTransactions, range, today]);

  // Rows that move the balances of the accounts in scope. The kept part of a hidden deposit is spending,
  // but the money already left capital when the deposit was paid, so it must not be subtracted again.
  const balanceRows = useMemo(() => {
    const ids = new Set(filteredAccounts.map((account) => account.id));
    return scopedTransactions.filter((transaction) => ids.has(transaction.accountId));
  }, [scopedTransactions, filteredAccounts]);

  const filteredTransactions = useMemo(() => inRange(scopedTransactions, range), [scopedTransactions, range]);

  const handlePeriodChange = (value: PeriodId) =>
    update(
      value === "custom"
        ? { period: value, from: customFrom || range.start || minDateISO, to: customTo || (range.end && range.end < maxDateISO ? range.end : maxDateISO) }
        : { period: value }
    );

  const effectiveCurrency = ownCurrency ?? baseCurrency;

  // True when the shown view holds an account in another currency than the base —
  // in that case those amounts have been restated, so we surface the rate used.
  const convertedToBase = restateBase && filteredAccounts.some((account) => account.currency !== baseCurrency);

  // Categories to offer: those of the accounts in view, whatever the period.
  const availableCategories = useMemo(
    () => [...new Set(scopedTransactions.map((transaction) => transaction.category as string))],
    [scopedTransactions]
  );

  const hasTaxes = useMemo(
    () => hasBusiness && scopedTransactions.some((t) => t.accountKind === "Business" && (TAX_CATEGORIES.has(t.category) || TAX_CATEGORIES.has(groupOf(t.category)))),
    [hasBusiness, scopedTransactions, groupOf]
  );
  const hasBusinessAccounts = useMemo(() => allAccounts.some((account) => account.kind === "Business"), [allAccounts]);

  const withholding = deductTaxes && hasBusiness && hasBusinessAccounts;
  /**
   * The rows of a period as the figures count them: refunds netted into their purchase (the bank rows
   * themselves, balances and the Transactions list stay untouched), transfers and the category filter
   * applied, company taxes withheld.
   */
  const analyze = useCallback(
    (window: DateRange) => {
      const unused: BankTransaction[] = [];
      const counted = (rows: BankTransaction[]) =>
        applyExclusions(rows, excludeInternalTransfers, new Set()).filter((row) => isChosen(categoryFilter, row.category));
      let rows = counted(netRefunds(inRange(scopedTransactions, window), scopedTransactions, unused));
      let taxTotal = 0;
      if (withholding) ({ rows, taxTotal } = withholdTaxes(rows));
      /** Refunds of earlier purchases that found no spending to lower: in no total, so the user is told. */
      const leftOutRefunds = counted(unused).reduce((sum, row) => sum + row.amount, 0);
      return { rows, taxTotal, leftOutRefunds };
    },
    [scopedTransactions, excludeInternalTransfers, categoryFilter, withholding]
  );
  const { rows: analyzedTransactions, taxTotal, leftOutRefunds } = useMemo(() => analyze(range), [analyze, range]);

  const spendingTransactions = useMemo(
    () =>
      analyzedTransactions.filter((transaction) => transaction.amount < 0),
    [analyzedTransactions]
  );

  const incomeTransactions = useMemo(
    () => analyzedTransactions.filter((transaction) => transaction.amount > 0),
    [analyzedTransactions]
  );

  const totals = useMemo(() => {
    // Withheld company taxes are already netted out of the income rows (see analyzedTransactions).
    const income = incomeTransactions.reduce((sum, transaction) => sum + transaction.amount, 0);
    const expense = Math.abs(spendingTransactions.reduce((sum, transaction) => sum + transaction.amount, 0));

    return {
      income,
      expense,
      net: income - expense,
      savingsRate: income > 0 ? (income - expense) / income : null,
      currentBalance: filteredAccounts.reduce(
        (sum, account) => sum + (restateBase ? account.currentBalance * rateToBase(account.currency) : account.currentBalance),
        0
      ),
      startBalance: filteredAccounts.reduce(
        (sum, account) => sum + (restateBase ? account.startBalance * rateToBase(account.currency) : account.startBalance),
        0
      ),
      avgExpense: spendingTransactions.length > 0 ? expense / spendingTransactions.length : 0,
    };
  }, [filteredAccounts, incomeTransactions, spendingTransactions, restateBase, rateToBase]);

  const monthlyData = useMemo(() => monthlyTotals(analyzedTransactions), [analyzedTransactions]);

  // Coverage and averages: the same function the agent tools use.
  const stats = useMemo(
    () => periodStats(filteredAccounts, rawTransactions, range, analyzedTransactions),
    [filteredAccounts, rawTransactions, range, analyzedTransactions]
  );
  const { averageMonths, avgMonthlyIncome, avgMonthlyExpense: avgMonthlySpend } = stats;
  const averagedTotals = {
    income: stats.averagedIncome,
    expense: stats.averagedExpense,
    net: stats.averagedIncome - stats.averagedExpense,
  };
  const partialKey = stats.months.filter((month) => month.status !== "complete").map((month) => month.month).join();
  // The same list while the months stay the same, so charts need not be rebuilt on every render.
  const partialMonths = useMemo(() => (partialKey ? partialKey.split(",") : []), [partialKey]);
  const uncountedRows = analyzedTransactions.length - stats.averaged.length;
  // The two stretches "what changed" puts side by side, to say which they are.
  const comparedMonths = useMemo(() => shiftMonths(stats.comparableMonths), [stats]);
  /** Spending per month of a category or group, from the same rows as the averages. */
  const monthlySpendOf = useMemo(() => {
    const byName = new Map<string, number>();
    stats.averaged.forEach((transaction) => {
      if (transaction.amount >= 0) return;
      for (const name of new Set([transaction.category, groupOf(transaction.category)])) {
        byName.set(name, (byName.get(name) ?? 0) + Math.abs(transaction.amount));
      }
    });
    return (name: string): number => (byName.get(name) ?? 0) / stats.averageMonths;
  }, [stats, groupOf]);
  const avgMonthlyNet = avgMonthlyIncome - avgMonthlySpend;

  // Balance at the start and end of the selected period; the change includes transfers, as money really moved.
  const periodBalance = useMemo(() => {
    const opening = filteredAccounts.reduce(
      (sum, account) =>
        sum + (restateBase ? account.startBalance * rateToBase(account.currency) : account.startBalance),
      0
    );
    let openingAtRange = opening;
    let change = 0;
    balanceRows.forEach((transaction) => {
      if (range.start && transaction.bookingDateISO < range.start) {
        openingAtRange += transaction.amount;
      } else if (range.end && transaction.bookingDateISO > range.end) {
        // Movements after the period do not change its balance.
      } else {
        change += transaction.amount;
      }
    });
    const result = {
      opening: Number(openingAtRange.toFixed(2)),
      closing: Number((openingAtRange + change).toFixed(2)),
      change: Number(change.toFixed(2)),
    };
    // Planned rows are not in the current balance, so with them the two rightly differ.
    const reachesToday = !range.end || range.end >= format(new Date(), "yyyy-MM-dd");
    if (!reachesToday || balanceRows.some((transaction) => transaction.isPlanned)) return result;
    return settleClosing(result, totals.currentBalance, balanceRows.length);
  }, [balanceRows, filteredAccounts, range, restateBase, rateToBase, totals.currentBalance]);

  // Runway: how many months the balance covers the average spend (plus the mandatory payment, see above).
  const runwayBurn = avgMonthlySpend + (withholding ? mandatoryMonthly * rateBetween(baseCurrency, effectiveCurrency, ratesToPivot) : 0);
  // Nothing to live on is zero months, not a negative number of them.
  // Capital ignores the category filter, so spending on only some categories says nothing about how long it lasts.
  const runwayMonths = runwayBurn > 0 && !narrows(categoryFilter) ? Math.max(totals.currentBalance, 0) / runwayBurn : null;

  // Per-quarter income/expense/net with quarter-over-quarter deltas. We keep a per-category
  // expense breakdown on each quarter so we can later explain *why* a quarter moved.
  const quarterlyData = useMemo(() => {
    const grouped = new Map<
      string,
      { label: string; income: number; expense: number; byCategory: Map<string, number> }
    >();

    // Quarters are compared by their comparable months only; a quarter without one is not offered.
    const comparable = new Set(stats.comparableMonths);
    analyzedTransactions.forEach((transaction) => {
      if (!comparable.has(transaction.monthKey)) return;
      const { key, label } = quarterOf(transaction.bookingDateISO);
      const current = grouped.get(key) ?? { label, income: 0, expense: 0, byCategory: new Map<string, number>() };
      if (transaction.amount > 0) {
        current.income += transaction.amount;
      } else {
        const spend = Math.abs(transaction.amount);
        current.expense += spend;
        current.byCategory.set(groupOf(transaction.category), (current.byCategory.get(groupOf(transaction.category)) ?? 0) + spend);
      }
      grouped.set(key, current);
    });

    return [...grouped.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value], index, all) => {
        const previous = index > 0 ? all[index - 1][1] : null;
        const income = Number(value.income.toFixed(2));
        const expense = Number(value.expense.toFixed(2));
        const net = Number((value.income - value.expense).toFixed(2));
        return {
          key,
          label: value.label,
          income,
          expense,
          net,
          savingsRate: income > 0 ? (income - expense) / income : null,
          byCategory: value.byCategory,
          incomeDelta: previous ? safeDelta(income, previous.income) : null,
          expenseDelta: previous ? safeDelta(expense, previous.expense) : null,
          netDelta: previous ? safeDelta(net, previous.income - previous.expense) : null,
        };
      });
  }, [analyzedTransactions, stats, groupOf]);

  // Explains the gap between the selected quarter (default: latest) and the one before it:
  // which expense categories drove the change, biggest absolute swing first.
  const quarterComparison = useMemo(() => {
    if (quarterlyData.length === 0) return null;

    let index = quarterlyData.length - 1;
    if (selectedQuarterKey) {
      const found = quarterlyData.findIndex((quarter) => quarter.key === selectedQuarterKey);
      if (found >= 0) index = found;
    }

    const current = quarterlyData[index];
    const previous = index > 0 ? quarterlyData[index - 1] : null;
    if (!previous) return { current, previous: null, drivers: [], perMonth: false };

    const { perMonth, divisors } = quarterBasis([current.key, previous.key], stats);
    const categories = new Set([...current.byCategory.keys(), ...previous.byCategory.keys()]);
    const drivers = [...categories]
      .map((category) => {
        const now = (current.byCategory.get(category) ?? 0) / divisors[0];
        const before = (previous.byCategory.get(category) ?? 0) / divisors[1];
        return { category, current: now, previous: before, change: Number((now - before).toFixed(2)) };
      })
      .filter((driver) => Math.abs(driver.change) >= 0.01)
      .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));

    const expense = current.expense / divisors[0];
    const earlier = previous.expense / divisors[1];
    return {
      current: { ...current, expense, expenseDelta: safeDelta(expense, earlier) },
      previous: { ...previous, expense: earlier },
      drivers,
      perMonth,
    };
  }, [quarterlyData, selectedQuarterKey, stats]);

  /** What the time charts cover: the period, cut to the time there are rows for. */
  const chartSpan = useMemo<Span | null>(() => {
    const from = range.start ?? minDateISO;
    const to = range.end && range.end < maxDateISO ? range.end : maxDateISO;
    return from && from <= to ? { from, to } : null;
  }, [range, minDateISO, maxDateISO]);

  // The balance day by day (week by week over more than two years), carried over quiet days.
  const balanceHistory = useMemo(() => {
    if (!chartSpan) return [];
    // Opening balances are restated in the base currency in the all-currencies view, like the amounts below.
    const startBalance = filteredAccounts.reduce(
      (sum, account) => sum + (restateBase ? account.startBalance * rateToBase(account.currency) : account.startBalance),
      0
    );
    const buckets = bucketsOf(chartSpan, spanDays(chartSpan) > 750 ? "week" : "day");
    const { opening, closing } = balanceSeries(startBalance, balanceRows, buckets);
    const points = buckets.map((bucket, index) => ({ date: bucket.to, balance: Number(closing[index].toFixed(2)) }));
    // One day is a line from where it began to where it ended, not a dot.
    if (points.length === 1) points.unshift({ date: shiftDays(chartSpan.from, -1), balance: Number(opening.toFixed(2)) });
    return points.map((point) => ({ ...point, label: formatDate(point.date) }));
  }, [chartSpan, balanceRows, filteredAccounts, restateBase, rateToBase]);

  const expenseByCategory = useMemo(() => {
    const grouped = new Map<string, { value: number; count: number }>();

    spendingTransactions.forEach((transaction) => {
      const current = grouped.get(transaction.category) ?? { value: 0, count: 0 };
      current.value += Math.abs(transaction.amount);
      current.count += 1;
      grouped.set(transaction.category, current);
    });

    const totalExpense = totals.expense || 1;

    return [...grouped.entries()]
      .map(([category, data]) => ({
        category,
        value: Number(data.value.toFixed(2)),
        count: data.count,
        share: data.value / totalExpense,
        avg: data.value / data.count,
      }))
      .sort((a, b) => b.value - a.value);
  }, [spendingTransactions, totals.expense]);

  const spendByMerchant = useMemo(() => {
    const grouped = new Map<string, number>();

    spendingTransactions.forEach((transaction) => {
      const key = merchantOf(transaction);
      grouped.set(key, (grouped.get(key) ?? 0) + Math.abs(transaction.amount));
    });

    return [...grouped.entries()]
      .map(([merchant, value]) => ({
        merchant: merchant.length > 28 ? `${merchant.slice(0, 28)}…` : merchant,
        value: Number(value.toFixed(2)),
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 12);
  }, [spendingTransactions]);

  const recentTransactions = useMemo(() => {
    const matches = searchMatcher(txSearch, categoryName, rawTransactions);
    return [...filteredTransactions]
      .filter((transaction) => isChosen(categoryFilter, transaction.category) && matches(transaction))
      .sort((a, b) =>
        a.bookingDateISO === b.bookingDateISO ? b.order - a.order : b.bookingDateISO.localeCompare(a.bookingDateISO)
      );
  }, [filteredTransactions, categoryFilter, txSearch, categoryName, rawTransactions]);

  const periodLabel =
    !range.start && !range.end
      ? t("period.allDates")
      : `${formatDate(range.start ?? (minDateISO || t("period.start")))} → ${formatDate(range.end ?? maxDateISO)}`;

  // Expense groups with their categories, biggest first (drives the expandable breakdown).
  const expenseTree = useMemo(() => {
    const groups = new Map<string, { total: number; kids: Map<string, { value: number; count: number }> }>();
    spendingTransactions.forEach((transaction) => {
      const group = groupOf(transaction.category);
      const entry = groups.get(group) ?? { total: 0, kids: new Map() };
      const amount = Math.abs(transaction.amount);
      entry.total += amount;
      const kid = entry.kids.get(transaction.category) ?? { value: 0, count: 0 };
      kid.value += amount;
      kid.count += 1;
      entry.kids.set(transaction.category, kid);
      groups.set(group, entry);
    });
    return [...groups.entries()]
      .map(([group, entry]) => ({
        group,
        total: Number(entry.total.toFixed(2)),
        kids:
          entry.kids.size === 1 && entry.kids.has(group)
            ? []
            : [...entry.kids.entries()]
                .map(([category, data]) => ({ category, value: Number(data.value.toFixed(2)), count: data.count }))
                .sort((a, b) => b.value - a.value),
      }))
      .sort((a, b) => b.total - a.total);
  }, [spendingTransactions, groupOf]);

  // Per-account figures for the Accounts tab: independent of the account/currency filters, honours the period.
  const accountStats = useMemo(() => {
    const byAccount = new Map<string, BankTransaction[]>();
    modelRows.forEach((transaction) => {
      if (!includePlanned && transaction.isPlanned) return;
      // Push, never copy: copying the list per row freezes the browser on a few thousand rows.
      const list = byAccount.get(transaction.accountId);
      if (list) list.push(transaction);
      else byAccount.set(transaction.accountId, [transaction]);
    });

    return allAccounts.map((account) => {
      const rows = sortByDate(byAccount.get(account.id) ?? []);
      const inRange = rows.filter(
        (transaction) =>
          (!range.start || transaction.bookingDateISO >= range.start) && (!range.end || transaction.bookingDateISO <= range.end)
      );
      let income = 0;
      let expense = 0;
      let internalIn = 0;
      let internalOut = 0;
      inRange.forEach((transaction) => {
        if (transaction.isInternalTransfer) {
          if (transaction.amount > 0) internalIn += transaction.amount;
          else internalOut += Math.abs(transaction.amount);
        } else if (transaction.amount > 0) income += transaction.amount;
        else expense += Math.abs(transaction.amount);
      });

      // From the account's first row on: before it there is nothing to draw.
      const first = rows[0]?.bookingDateISO;
      const span = first && chartSpan && first <= chartSpan.to ? { from: first > chartSpan.from ? first : chartSpan.from, to: chartSpan.to } : null;
      const series = span ? balanceSeries(account.startBalance, rows, bucketsOf(span, autoStep(span))).closing : [];

      return {
        account,
        income,
        expense,
        net: income - expense,
        internalIn,
        internalOut,
        count: inRange.length,
        totalCount: rows.length,
        lastDate: rows.at(-1)?.bookingDateISO ?? null,
        balanceBase: account.currentBalance * rateToBase(account.currency),
        series: series.map((value) => Number(value.toFixed(2))),
      };
    });
  }, [modelRows, includePlanned, allAccounts, range, chartSpan, rateToBase]);

  // Which expense categories moved most: the last comparable months against the ones before them.
  const categoryMovers = useMemo(() => {
    if (!comparedMonths) return [];
    const months = [...comparedMonths.previous, ...comparedMonths.last];
    return categoryShifts(stats).map((item) => ({
      ...item,
      spark: months.map((month) =>
        spendingTransactions.reduce(
          (total, transaction) =>
            transaction.monthKey === month && groupOf(transaction.category) === item.category ? total - transaction.amount : total,
          0
        )
      ),
    }));
  }, [stats, comparedMonths, spendingTransactions, groupOf]);

  const setAccountFilter = (accounts: Choice) => update({ accounts });
  /** Buttons that lead to another page: replace, so Back does not return to a half-made view. */
  const setSelectedAccountId = (id: string) =>
    update({ accounts: id === "all" ? DEFAULT_FILTERS.accounts : { mode: "only", names: [id] } }, "replace");
  const setCategoryFilter = (categories: Choice) => update({ categories });
  const resetFilters = () => update(DEFAULT_FILTERS);
  const setIncludeInvestments = (investments: boolean) => update({ investments });
  const setIncludeDebts = (debts: boolean) => update({ debts });
  const setIncludeDeposits = (deposits: boolean) => update({ deposits });
  const setExcludeInternalTransfers = (excludeTransfers: boolean) => update({ excludeTransfers });
  const setIncludePlanned = (planned: boolean) => update({ planned });
  const setDeductTaxes = (taxes: boolean) => update({ taxes });
  const setSelectedCurrency = (currency: string) => update({ currency });
  const setSelectedKind = (kind: string) => update({ kind });
  const setCustomFrom = (from: string) => update({ from });
  const setCustomTo = (to: string) => update({ to });
  const setTxSearch = (search: string) => update({ search }, "replace");

  return {
    isDemo,
    /** Every stored and planned row, unfiltered and in its account currency: what editing works on. */
    allTransactions: rawTransactions,
    filters, updateFilters: update, jumpTo: jump, resetFilters, analyze,
    expenseTree,
    accountStats,
    categoryMovers,
    accounts, allAccounts, ratesToBase, rateToBase, baseCurrency, setBaseCurrency, kindOptions, currencyOptions,
    selectedAccounts, accountFilter, setAccountFilter, setSelectedAccountId, selectedCurrency, setSelectedCurrency, selectedKind, setSelectedKind,
    selectedAccount, filteredAccounts, filteredTransactions, analyzedTransactions,
    excludeInternalTransfers, setExcludeInternalTransfers, includePlanned, setIncludePlanned, plannedCount,
    includeInvestments, setIncludeInvestments, hasInvestmentAccounts, investmentsTotal,
    includeDebts, setIncludeDebts, hasDebtAccounts, debtsTotal,
    includeDeposits, setIncludeDeposits, hasDepositAccounts, depositsTotal, savedCapital, saveCapital,
    deductTaxes: withholding, deductTaxesChoice: deductTaxes, setDeductTaxes, hasBusiness, setHasBusiness, hasTaxes, taxTotal, mandatoryMonthly, setMandatoryMonthly,
    period, handlePeriodChange, customFrom, setCustomFrom, customTo, setCustomTo, range, chartSpan, minDateISO, maxDateISO, periodLabel,
    selectedQuarterKey, setSelectedQuarterKey,
    categoryFilter, setCategoryFilter, hasCategoryFilter: narrows(categoryFilter), availableCategories,
    dataMonths,
    txSearch, setTxSearch, effectiveCurrency, convertedToBase,
    totals, monthlyData, averageMonths, averagedTotals, partialMonths, missingAccounts: stats.missing, uncountedRows, comparableMonths: stats.comparableMonths, leftOut: stats.leftOut, comparedMonths, emptySince, leftOutRefunds, shortDays: stats.shortDays, monthlySpendOf, avgMonthlySpend, avgMonthlyIncome, avgMonthlyNet, periodBalance, runwayMonths,
    quarterlyData, quarterComparison, balanceHistory,
    expenseByCategory, spendByMerchant,
    recentTransactions, spendingTransactions, incomeTransactions,
  };
}

export type FinanceModel = ReturnType<typeof useFinanceModel>;

const FinanceContext = createContext<FinanceModel | null>(null);

export function FinanceProvider({ children, ...input }: FinanceInput & { children: React.ReactNode }) {
  const model = useFinanceModel(input);
  return <FinanceContext.Provider value={model}>{children}</FinanceContext.Provider>;
}

export function useFinance(): FinanceModel {
  const context = useContext(FinanceContext);
  if (!context) throw new Error("useFinance must be used within a FinanceProvider");
  return context;
}
