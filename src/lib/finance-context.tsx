"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { format, getDay, getQuarter, getYear, parseISO } from "date-fns";
import { formatDate } from "@/lib/format";
import { settleClosing } from "@/lib/money";
import type { AccountKind, AccountSummary, BankTransaction } from "@/types/bank";
import {
  applyExclusions,
  computeRange,
  inRange,
  modelRowsOf,
  monthlyTotals,
  netRefunds,
  scopedAccounts,
  scopedRows,
  visibleAccounts,
  visibleRows,
  withholdTaxes,
  type PeriodId,
  type ScopeFilter,
} from "@/lib/analytics/dashboard";
import { periodStats } from "@/lib/analytics/coverage";
import { categoryShifts, quarterBasis } from "@/lib/analytics/windows";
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
  isDemo: boolean;
}

/** Stable sortable quarter key (`2026-Q2`) plus a human label (`Q2 2026`). */
const quarterOf = (iso: string): { key: string; label: string } => {
  const date = parseISO(iso);
  const quarter = getQuarter(date);
  const year = getYear(date);
  return { key: `${year}-Q${quarter}`, label: `Q${quarter} ${year}` };
};

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

const sortByDate = (rows: BankTransaction[]): BankTransaction[] =>
  [...rows].sort((a, b) =>
    a.bookingDateISO === b.bookingDateISO ? a.order - b.order : a.bookingDateISO.localeCompare(b.bookingDateISO)
  );

export const safeDelta = (current: number, previous: number): number | null => {
  if (!Number.isFinite(previous) || previous === 0) return null;
  return (current - previous) / Math.abs(previous);
};

// Every time series is monthly: one bucket per calendar month.
const bucketKey = (transaction: BankTransaction): { key: string; label: string } => ({
  key: transaction.monthKey,
  label: transaction.monthKey,
});

function useFinanceModel({ accounts: allAccounts, transactions: rawTransactions, ratesToPivot, displayCurrency, isDemo }: FinanceInput) {
  const { t, categoryName } = useI18n();
  const { groupOf } = useCatalog();
  // Investment portfolios (e.g. XTB) are excluded from capital unless explicitly included.
  const [includeInvestments, setIncludeInvestments] = useState<boolean>(false);
  // Personal debts (what people owe me / I owe them) are part of capital unless switched off.
  const [includeDebts, setIncludeDebts] = useState<boolean>(true);
  const hasInvestmentAccounts = useMemo(() => allAccounts.some((account) => account.isInvestment), [allAccounts]);
  const hasDebtAccounts = useMemo(() => allAccounts.some((account) => account.isDebt), [allAccounts]);
  // Deposits are blocked money with only a promise of return, so they stay out of capital by default.
  const [includeDeposits, setIncludeDeposits] = useState<boolean>(false);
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
  const kindOptions = useMemo(() => [...new Set(accounts.map((account) => account.kind))], [accounts]);

  const [selectedAccountId, setSelectedAccountId] = useState<string>("all");
  const [pickedCurrency, setSelectedCurrency] = useState<string>("all");
  const [pickedKind, setSelectedKind] = useState<"all" | AccountKind>("all");
  // Editing or deleting accounts can remove the last one of a picked currency or type.
  const selectedCurrency = currencyOptions.includes(pickedCurrency) ? pickedCurrency : "all";
  const selectedKind = pickedKind !== "all" && kindOptions.includes(pickedKind) ? pickedKind : "all";
  const [excludeInternalTransfers, setExcludeInternalTransfers] = useState<boolean>(true);
  const [includePlanned, setIncludePlanned] = useState<boolean>(false);
  const [period, setPeriod] = useState<PeriodId>("all");
  const [customFrom, setCustomFrom] = useState<string>("");
  const [customTo, setCustomTo] = useState<string>("");
  const [selectedQuarterKey, setSelectedQuarterKey] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  // A focused value may be a group ("Food & Drink") or a single category ("Groceries").
  const inActive = useCallback(
    (category: string): boolean => !activeCategory || category === activeCategory || groupOf(category) === activeCategory,
    [activeCategory, groupOf]
  );
  const [excludedCategories, setExcludedCategories] = useState<Set<string>>(new Set());
  const [deductTaxes, setDeductTaxes] = useState<boolean>(false);
  // A fixed payment due every month even without income (e.g. social security), in the base currency.
  // It counts towards the runway when business taxes are netted out of income and so leave expenses.
  const [mandatoryMonthly, setMandatoryMonthly] = useState<number>(0);
  const [txSearch, setTxSearch] = useState<string>("");

  const selectedAccount = useMemo(
    () => accounts.find((account) => account.id === selectedAccountId) ?? null,
    [accounts, selectedAccountId]
  );

  const scope = useMemo<ScopeFilter>(
    () => ({ account: selectedAccount, kind: selectedKind, currency: selectedCurrency }),
    [selectedAccount, selectedKind, selectedCurrency]
  );
  const filteredAccounts = useMemo(() => scopedAccounts(accounts, scope), [accounts, scope]);

  const plannedCount = useMemo(() => transactions.filter((transaction) => transaction.isPlanned).length, [transactions]);

  const baseTransactions = useMemo(
    () => (includePlanned ? transactions : transactions.filter((transaction) => !transaction.isPlanned)),
    [includePlanned, transactions]
  );

  // Amounts are restated in the base currency only in the "all currencies" view; a single selected account stays in its own currency.
  const restateBase = selectedCurrency === "all" && !selectedAccount;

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

  const range = useMemo(
    () => computeRange(period, maxDateISO, customFrom, customTo),
    [period, maxDateISO, customFrom, customTo]
  );

  // Rows that move the balances of the accounts in scope. The kept part of a hidden deposit is spending,
  // but the money already left capital when the deposit was paid, so it must not be subtracted again.
  const balanceRows = useMemo(() => {
    const ids = new Set(filteredAccounts.map((account) => account.id));
    return scopedTransactions.filter((transaction) => ids.has(transaction.accountId));
  }, [scopedTransactions, filteredAccounts]);

  const filteredTransactions = useMemo(() => inRange(scopedTransactions, range), [scopedTransactions, range]);

  const handlePeriodChange = (value: PeriodId) => {
    if (value === "custom") {
      if (!customFrom) setCustomFrom(minDateISO);
      if (!customTo) setCustomTo(maxDateISO);
    }
    setPeriod(value);
  };

  const effectiveCurrency = selectedAccount
    ? selectedAccount.currency
    : selectedCurrency === "all"
      ? baseCurrency
      : selectedCurrency;

  // True when the "all currencies" view holds an account in another currency than the base —
  // in that case those amounts have been restated, so we surface the rate used.
  const convertedToBase =
    !selectedAccount && selectedCurrency === "all" && filteredAccounts.some((account) => account.currency !== baseCurrency);

  // Categories present in the current scope, so the exclusion list only offers what exists.
  // Taxes are intentionally left out here — they have their own dedicated toggle.
  const availableCategories = useMemo(
    () =>
      [...new Set(scopedTransactions.map((transaction) => transaction.category))]
        .filter((category) => !TAX_CATEGORIES.has(category) && !TAX_CATEGORIES.has(groupOf(category)))
        .sort((a, b) => a.localeCompare(b)),
    [scopedTransactions, groupOf]
  );

  // Exclusion picker options as a tree: group → categories actually present in the current scope.
  const categoryOptions = useMemo(() => {
    const groups = new Map<string, Set<string>>();
    availableCategories.forEach((category) => {
      const group = groupOf(category);
      groups.set(group, (groups.get(group) ?? new Set<string>()).add(category));
    });
    return [...groups.entries()]
      .map(([group, kids]) => ({ group, kids: [...kids].filter((kid) => kid !== group).sort((a, b) => a.localeCompare(b)) }))
      .sort((a, b) => a.group.localeCompare(b.group));
  }, [availableCategories, groupOf]);

  const hasTaxes = useMemo(
    () => scopedTransactions.some((t) => t.accountKind === "Business" && (TAX_CATEGORIES.has(t.category) || TAX_CATEGORIES.has(groupOf(t.category)))),
    [scopedTransactions, groupOf]
  );
  const hasBusinessAccounts = useMemo(() => allAccounts.some((account) => account.kind === "Business"), [allAccounts]);

  // For analysis refunds are netted into their purchase; the bank rows themselves (balances, the
  // Transactions list) stay untouched.
  const { nettedTransactions, unusedRefunds } = useMemo(() => {
    const unused: BankTransaction[] = [];
    return { nettedTransactions: netRefunds(filteredTransactions, scopedTransactions, unused), unusedRefunds: unused };
  }, [filteredTransactions, scopedTransactions]);
  /** Refunds of earlier purchases that found no spending to lower: in no total, so the user is told. */
  const leftOutRefunds = useMemo(
    () => applyExclusions(unusedRefunds, excludeInternalTransfers, excludedCategories).reduce((sum, row) => sum + row.amount, 0),
    [unusedRefunds, excludeInternalTransfers, excludedCategories]
  );

  const unwithheldTransactions = useMemo(
    () => applyExclusions(nettedTransactions, excludeInternalTransfers, excludedCategories),
    [excludeInternalTransfers, excludedCategories, nettedTransactions]
  );

  const withholding = deductTaxes && hasBusinessAccounts;
  const { analyzedTransactions, taxTotal } = useMemo(() => {
    if (!withholding) return { analyzedTransactions: unwithheldTransactions, taxTotal: 0 };
    const result = withholdTaxes(unwithheldTransactions);
    return { analyzedTransactions: result.rows, taxTotal: result.taxTotal };
  }, [withholding, unwithheldTransactions]);

  const toggleExcludedCategory = (category: string) =>
    setExcludedCategories((current) => {
      const next = new Set(current);
      if (next.has(category)) {
        next.delete(category);
      } else {
        next.add(category);
      }
      return next;
    });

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

  const monthDeltas = useMemo(() => {
    const last = monthlyData.at(-1) ?? null;
    const prev = monthlyData.length >= 2 ? monthlyData[monthlyData.length - 2] : null;
    if (!last || !prev) {
      return { income: null, expense: null, net: null };
    }
    return {
      income: safeDelta(last.income, prev.income),
      expense: safeDelta(last.expense, prev.expense),
      net: safeDelta(last.net, prev.net),
    };
  }, [monthlyData]);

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
  const partialMonths = stats.months.filter((month) => month.status !== "complete").map((month) => month.month);
  const uncountedRows = analyzedTransactions.length - stats.averaged.length;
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
  const runwayMonths = runwayBurn > 0 ? Math.max(totals.currentBalance, 0) / runwayBurn : null;

  const bestIncomeMonth = useMemo(
    () => monthlyData.reduce<(typeof monthlyData)[number] | null>((max, m) => (!max || m.income > max.income ? m : max), null),
    [monthlyData]
  );

  // Per-quarter income/expense/net with quarter-over-quarter deltas. We keep a per-category
  // expense breakdown on each quarter so we can later explain *why* a quarter moved.
  const quarterlyData = useMemo(() => {
    const grouped = new Map<
      string,
      { label: string; income: number; expense: number; byCategory: Map<string, number> }
    >();

    analyzedTransactions.forEach((transaction) => {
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
  }, [analyzedTransactions, groupOf]);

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

  const cashflowSeries = useMemo(() => {
    const grouped = new Map<string, { label: string; income: number; expense: number }>();

    analyzedTransactions.forEach((transaction) => {
      const { key, label } = bucketKey(transaction);
      const current = grouped.get(key) ?? { label, income: 0, expense: 0 };
      if (transaction.amount > 0) {
        current.income += transaction.amount;
      } else {
        current.expense += Math.abs(transaction.amount);
      }
      grouped.set(key, current);
    });

    return [...grouped.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, value]) => ({
        label: value.label,
        income: Number(value.income.toFixed(2)),
        expense: Number(value.expense.toFixed(2)),
        net: Number((value.income - value.expense).toFixed(2)),
      }));
  }, [analyzedTransactions]);

  const spendTrend = useMemo(
    () => cashflowSeries.map((item) => ({ label: item.label, value: item.expense })),
    [cashflowSeries]
  );

  const balanceHistory = useMemo(() => {
    const sorted = sortByDate(balanceRows);
    // Opening balances are restated in the base currency in the all-currencies view, like the amounts below.
    const startBalance = filteredAccounts.reduce(
      (sum, account) => sum + (restateBase ? account.startBalance * rateToBase(account.currency) : account.startBalance),
      0
    );
    const byDay = new Map<string, number>();
    let runningBalance = startBalance;

    sorted.forEach((transaction) => {
      runningBalance += transaction.amount;
      byDay.set(transaction.bookingDateISO, Number(runningBalance.toFixed(2)));
    });

    return [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .filter(([date]) => {
        if (range.start && date < range.start) return false;
        if (range.end && date > range.end) return false;
        return true;
      })
      .map(([date, balance]) => ({
        date,
        label: format(parseISO(date), "dd.MM.yy"),
        balance,
      }));
  }, [balanceRows, filteredAccounts, range, restateBase, rateToBase]);

  const cumulativeFlow = useMemo(() => {
    const byBucket = new Map<string, { label: string; net: number }>();

    analyzedTransactions.forEach((transaction) => {
      const { key, label } = bucketKey(transaction);
      const current = byBucket.get(key) ?? { label, net: 0 };
      current.net += transaction.amount;
      byBucket.set(key, current);
    });

    return [...byBucket.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .reduce<{ label: string; cumulative: number }[]>((acc, [, value]) => {
        const previous = acc.length > 0 ? acc[acc.length - 1].cumulative : 0;
        acc.push({ label: value.label, cumulative: Number((previous + value.net).toFixed(2)) });
        return acc;
      }, []);
  }, [analyzedTransactions]);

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

  const donutData = useMemo(
    () => expenseByCategory.slice(0, 9).map((item) => ({ category: item.category, value: item.value, share: item.share })),
    [expenseByCategory]
  );

  const spendByMerchant = useMemo(() => {
    const grouped = new Map<string, number>();

    spendingTransactions.forEach((transaction) => {
      if (!inActive(transaction.category)) return;
      const key = transaction.merchant.trim() || "Unknown merchant";
      grouped.set(key, (grouped.get(key) ?? 0) + Math.abs(transaction.amount));
    });

    return [...grouped.entries()]
      .map(([merchant, value]) => ({
        merchant: merchant.length > 28 ? `${merchant.slice(0, 28)}…` : merchant,
        value: Number(value.toFixed(2)),
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 12);
  }, [spendingTransactions, inActive]);

  const weekdaySpending = useMemo(() => {
    const totalsByDay = new Map<number, number>();

    spendingTransactions.forEach((transaction) => {
      const day = getDay(parseISO(transaction.bookingDateISO));
      totalsByDay.set(day, (totalsByDay.get(day) ?? 0) + Math.abs(transaction.amount));
    });

    return WEEKDAY_ORDER.map((day) => ({
      weekday: t(`weekday.${day}`),
      value: Number((totalsByDay.get(day) ?? 0).toFixed(2)),
    }));
  }, [spendingTransactions, t]);

  const topCategory = expenseByCategory[0] ?? null;
  const biggestSingleExpense = useMemo(
    () => spendingTransactions.reduce<BankTransaction | null>((max, t) => (!max || t.amount < max.amount ? t : max), null),
    [spendingTransactions]
  );

  const focusedSpending = useMemo(
    () => (activeCategory ? spendingTransactions.filter((t) => inActive(t.category)) : spendingTransactions),
    [activeCategory, inActive, spendingTransactions]
  );

  const biggestExpenses = useMemo(
    () => [...focusedSpending].sort((a, b) => a.amount - b.amount).slice(0, 12),
    [focusedSpending]
  );

  const recentTransactions = useMemo(() => {
    const query = txSearch.trim().toLowerCase();
    return [...filteredTransactions]
      .filter((transaction) => {
        if (!inActive(transaction.category)) return false;
        if (!query) return true;
        return (
          transaction.description.toLowerCase().includes(query) ||
          transaction.merchant.toLowerCase().includes(query) ||
          transaction.category.toLowerCase().includes(query) ||
          categoryName(transaction.category).toLowerCase().includes(query)
        );
      })
      .sort((a, b) =>
        a.bookingDateISO === b.bookingDateISO ? b.order - a.order : b.bookingDateISO.localeCompare(a.bookingDateISO)
      );
  }, [filteredTransactions, inActive, txSearch, categoryName]);

  const toggleCategory = (category: string) =>
    setActiveCategory((current) => (current === category ? null : category));

  const periodLabel =
    !range.start && !range.end
      ? t("period.allDates")
      : `${formatDate(range.start ?? (minDateISO || t("period.start")))} → ${formatDate(range.end ?? maxDateISO)}`;

  // Per-category spending over time, bucketed by month (drives the category line chart).
  const categoryTrend = useMemo(() => {
    const buckets = new Map<string, string>();
    const byCategory = new Map<string, Map<string, number>>();

    spendingTransactions.forEach((transaction) => {
      const { key, label } = bucketKey(transaction);
      buckets.set(key, label);
      const series = byCategory.get(transaction.category) ?? new Map<string, number>();
      series.set(key, (series.get(key) ?? 0) + Math.abs(transaction.amount));
      byCategory.set(transaction.category, series);
    });

    const keys = [...buckets.keys()].sort((a, b) => a.localeCompare(b));
    const categories = [...byCategory.entries()]
      .map(([category, series]) => {
        const values = keys.map((key) => Number((series.get(key) ?? 0).toFixed(2)));
        return { category, group: groupOf(category), values, total: values.reduce((sum, value) => sum + value, 0) };
      })
      .sort((a, b) => b.total - a.total);

    return { buckets: keys.map((key) => ({ key, label: buckets.get(key) ?? key })), categories };
  }, [spendingTransactions, groupOf]);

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

      let running = account.startBalance;
      const monthEnd = new Map<string, number>();
      rows.forEach((transaction) => {
        running += transaction.amount;
        monthEnd.set(transaction.monthKey, Number(running.toFixed(2)));
      });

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
        series: [...monthEnd.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, value]) => value),
      };
    });
  }, [modelRows, includePlanned, allAccounts, range, rateToBase]);

  // Which expense categories moved most: the last 3 months of data against the 3 before them.
  const categoryMovers = useMemo(() => {
    const sparkMonths = [...new Set(spendingTransactions.map((transaction) => transaction.monthKey))].sort().slice(-6);
    return categoryShifts(stats).map((item) => ({
      ...item,
      spark: sparkMonths.map((month) =>
        spendingTransactions.reduce(
          (total, transaction) =>
            transaction.monthKey === month && groupOf(transaction.category) === item.category ? total - transaction.amount : total,
          0
        )
      ),
    }));
  }, [stats, spendingTransactions, groupOf]);

  return {
    isDemo,
    /** Every stored and planned row, unfiltered and in its account currency: what editing works on. */
    allTransactions: rawTransactions,
    categoryOptions, expenseTree,
    accountStats,
    categoryMovers,
    accounts, allAccounts, ratesToBase, rateToBase, baseCurrency, setBaseCurrency, kindOptions, currencyOptions,
    selectedAccountId, setSelectedAccountId, selectedCurrency, setSelectedCurrency, selectedKind, setSelectedKind,
    selectedAccount, filteredAccounts, filteredTransactions, analyzedTransactions,
    excludeInternalTransfers, setExcludeInternalTransfers, includePlanned, setIncludePlanned, plannedCount,
    includeInvestments, setIncludeInvestments, hasInvestmentAccounts, investmentsTotal,
    includeDebts, setIncludeDebts, hasDebtAccounts, debtsTotal,
    includeDeposits, setIncludeDeposits, hasDepositAccounts, depositsTotal,
    deductTaxes: withholding, setDeductTaxes, hasTaxes, taxTotal, mandatoryMonthly, setMandatoryMonthly,
    period, handlePeriodChange, customFrom, setCustomFrom, customTo, setCustomTo, range, minDateISO, maxDateISO, periodLabel,
    selectedQuarterKey, setSelectedQuarterKey,
    activeCategory, setActiveCategory, toggleCategory, excludedCategories, setExcludedCategories, toggleExcludedCategory, availableCategories,
    txSearch, setTxSearch, effectiveCurrency, convertedToBase,
    totals, monthlyData, averageMonths, averagedTotals, partialMonths, missingAccounts: stats.missing, uncountedRows, leftOutRefunds, shortDays: stats.shortDays, monthlySpendOf, monthDeltas, avgMonthlySpend, avgMonthlyIncome, avgMonthlyNet, periodBalance, runwayMonths,
    bestIncomeMonth, quarterlyData, quarterComparison, cashflowSeries, spendTrend, balanceHistory, cumulativeFlow,
    expenseByCategory, donutData, spendByMerchant, weekdaySpending, topCategory, biggestSingleExpense, biggestExpenses,
    recentTransactions, spendingTransactions, incomeTransactions, categoryTrend,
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
