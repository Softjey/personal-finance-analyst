"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import {
  endOfMonth,
  endOfQuarter,
  endOfYear,
  format,
  getDay,
  getQuarter,
  getYear,
  parseISO,
  startOfMonth,
  startOfQuarter,
  startOfYear,
  subMonths,
  subQuarters,
  subYears,
} from "date-fns";
import type { AccountKind, AccountSummary, BankTransaction } from "@/types/bank";
import { groupOf, TAX_CATEGORIES } from "@/lib/categories";
import { useI18n } from "@/lib/i18n-context";
import { rateBetween } from "@/lib/currencies";

export interface FinanceInput {
  accounts: AccountSummary[];
  transactions: BankTransaction[];
  ratesToPivot: Record<string, number>;
  displayCurrency: string;
  isDemo: boolean;
}

/** In the "all currencies" view we restate every row in the base currency so totals are comparable. */
const toBaseRow = (transaction: BankTransaction, base: string, baseRateToPivot: number): BankTransaction =>
  transaction.currency === base
    ? transaction
    : {
        ...transaction,
        amount: transaction.amountPivot / baseRateToPivot,
        balanceAfter: transaction.balanceAfterPivot / baseRateToPivot,
        currency: base,
      };

export const PERIOD_OPTIONS = [
  { id: "all" },
  { id: "this-month" },
  { id: "last-month" },
  { id: "this-quarter" },
  { id: "last-quarter" },
  { id: "this-year" },
  { id: "last-year" },
  { id: "3m" },
  { id: "6m" },
  { id: "12m" },
  { id: "custom" },
] as const;

export type PeriodId = (typeof PERIOD_OPTIONS)[number]["id"];

interface DateRange {
  start: string | null;
  end: string | null;
}

const isoDay = (date: Date): string => format(date, "yyyy-MM-dd");

/**
 * Calendar periods are anchored to the latest transaction date (anchorISO),
 * so "this month/year" always refers to the most recent data, not the wall clock.
 */
const computeRange = (period: PeriodId, anchorISO: string, customFrom: string, customTo: string): DateRange => {
  if (period === "all" || !anchorISO) return { start: null, end: null };

  if (period === "custom") {
    return { start: customFrom || null, end: customTo || null };
  }

  const anchor = parseISO(anchorISO);

  switch (period) {
    case "this-month":
      return { start: isoDay(startOfMonth(anchor)), end: isoDay(endOfMonth(anchor)) };
    case "last-month": {
      const previous = subMonths(anchor, 1);
      return { start: isoDay(startOfMonth(previous)), end: isoDay(endOfMonth(previous)) };
    }
    case "this-quarter":
      return { start: isoDay(startOfQuarter(anchor)), end: isoDay(endOfQuarter(anchor)) };
    case "last-quarter": {
      const previous = subQuarters(anchor, 1);
      return { start: isoDay(startOfQuarter(previous)), end: isoDay(endOfQuarter(previous)) };
    }
    case "this-year":
      return { start: isoDay(startOfYear(anchor)), end: isoDay(endOfYear(anchor)) };
    case "last-year": {
      const previous = subYears(anchor, 1);
      return { start: isoDay(startOfYear(previous)), end: isoDay(endOfYear(previous)) };
    }
    case "3m":
      return { start: isoDay(subMonths(anchor, 3)), end: null };
    case "6m":
      return { start: isoDay(subMonths(anchor, 6)), end: null };
    case "12m":
      return { start: isoDay(subMonths(anchor, 12)), end: null };
    default:
      return { start: null, end: null };
  }
};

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
    () =>
      allAccounts.filter(
        (account) =>
          (includeInvestments || !account.isInvestment) &&
          (includeDebts || !account.isDebt) &&
          (includeDeposits || !account.isDeposit)
      ),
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
  const modelRows = useMemo(() => {
    if (!includeInvestments || !hasInvestmentAccounts) return rawTransactions;
    return rawTransactions.map((row) =>
      row.category === "Investments" && row.amount < 0
        ? { ...row, category: "Internal Transfer" as const, isInternalTransfer: true }
        : row
    );
  }, [rawTransactions, includeInvestments, hasInvestmentAccounts]);
  const transactions = useMemo(() => {
    const shown = new Set(accounts.map((account) => account.id));
    const depositIds = new Set(allAccounts.filter((account) => account.isDeposit).map((account) => account.id));
    // Out-of-scope accounts: their own rows must not leak into balances either.
    // A hidden deposit still shows the part the landlord kept: that is real spending.
    return modelRows.filter(
      (row) => shown.has(row.accountId) || (depositIds.has(row.accountId) && !row.isInternalTransfer)
    );
  }, [modelRows, accounts, allAccounts]);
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
    [activeCategory]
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

  const filteredAccounts = useMemo(() => {
    if (selectedAccount) return [selectedAccount];

    return accounts.filter((account) => {
      if (selectedKind !== "all" && account.kind !== selectedKind) return false;
      if (selectedCurrency !== "all" && account.currency !== selectedCurrency) return false;
      return true;
    });
  }, [accounts, selectedAccount, selectedKind, selectedCurrency]);

  const plannedCount = useMemo(() => transactions.filter((transaction) => transaction.isPlanned).length, [transactions]);

  const baseTransactions = useMemo(
    () => (includePlanned ? transactions : transactions.filter((transaction) => !transaction.isPlanned)),
    [includePlanned, transactions]
  );

  // Amounts are restated in the base currency only in the "all currencies" view; a single selected account stays in its own currency.
  const restateBase = selectedCurrency === "all" && !selectedAccount;

  const scopedTransactions = useMemo(() => {
    if (selectedAccount) {
      return baseTransactions.filter((transaction) => transaction.accountId === selectedAccount.id);
    }

    const rows = baseTransactions.filter((transaction) => {
      if (selectedKind !== "all" && transaction.accountKind !== selectedKind) return false;
      if (selectedCurrency !== "all" && transaction.currency !== selectedCurrency) return false;
      return true;
    });
    // "all currencies" → restate every row in the base currency so charts/totals can sum them.
    if (!restateBase) return rows;
    const baseRateToPivot = ratesToPivot[baseCurrency] ?? 1;
    return rows.map((row) => toBaseRow(row, baseCurrency, baseRateToPivot));
  }, [selectedAccount, selectedKind, selectedCurrency, baseTransactions, restateBase, ratesToPivot, baseCurrency]);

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

  const filteredTransactions = useMemo(() => {
    if (!range.start && !range.end) return scopedTransactions;
    return scopedTransactions.filter((transaction) => {
      if (range.start && transaction.bookingDateISO < range.start) return false;
      if (range.end && transaction.bookingDateISO > range.end) return false;
      return true;
    });
  }, [scopedTransactions, range]);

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
        .filter((category) => !TAX_CATEGORIES.has(category))
        .sort((a, b) => a.localeCompare(b)),
    [scopedTransactions]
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
  }, [availableCategories]);

  const hasTaxes = useMemo(
    () => scopedTransactions.some((t) => t.accountKind === "Business" && TAX_CATEGORIES.has(t.category)),
    [scopedTransactions]
  );
  const hasBusinessAccounts = useMemo(() => allAccounts.some((account) => account.kind === "Business"), [allAccounts]);

  // A refund reverses a purchase, so for analysis it is netted into that purchase (same month, same category)
  // instead of showing up as extra income + extra spending. The bank rows themselves (balances, the
  // Transactions list) stay untouched. A refund whose purchase is outside the selected period stays as is.
  const nettedTransactions = useMemo(() => {
    const present = new Map(filteredTransactions.map((transaction) => [transaction.id, transaction]));
    const reduction = new Map<string, number>();
    const rows: BankTransaction[] = [];
    filteredTransactions.forEach((transaction) => {
      const original = transaction.refundOf ? present.get(transaction.refundOf) : undefined;
      // A row the user marked as an own transfer (or whose purchase they did) is no longer a refund of it.
      if (
        !original ||
        original.amount >= 0 ||
        transaction.amount <= 0 ||
        original.isInternalTransfer !== transaction.isInternalTransfer
      ) {
        rows.push(transaction);
        return;
      }
      const room = Math.abs(original.amount) - (reduction.get(original.id) ?? 0);
      const netted = Math.min(transaction.amount, room);
      reduction.set(original.id, (reduction.get(original.id) ?? 0) + netted);
      // Refund larger than the purchase (rare, FX): the surplus remains as ordinary income.
      if (transaction.amount - netted > 0.005) rows.push({ ...transaction, amount: transaction.amount - netted });
    });
    return rows.flatMap((transaction) => {
      const cut = reduction.get(transaction.id);
      if (!cut) return [transaction];
      const amount = transaction.amount + cut;
      return Math.abs(amount) > 0.005 ? [{ ...transaction, amount }] : [];
    });
  }, [filteredTransactions]);

  const unwithheldTransactions = useMemo(
    () =>
      nettedTransactions.filter((transaction) => {
        if (excludeInternalTransfers && transaction.isInternalTransfer) return false;
        if (excludedCategories.has(transaction.category) || excludedCategories.has(groupOf(transaction.category))) return false;
        return true;
      }),
    [excludeInternalTransfers, excludedCategories, nettedTransactions]
  );

  // "Withhold taxes" is a company-only concept: company taxes (ZUS etc. paid from Business accounts)
  // are netted against that month's Business income, never against personal income (e.g. a salary
  // that already arrives net of tax). Any company tax not covered by company income stays an
  // ordinary expense, and personal-account taxes are never withheld. Net result is unchanged.
  const withholding = deductTaxes && hasBusinessAccounts;
  const { analyzedTransactions, taxTotal } = useMemo(() => {
    if (!withholding) return { analyzedTransactions: unwithheldTransactions, taxTotal: 0 };

    const isBusinessIncome = (t: BankTransaction) =>
      t.amount > 0 && t.accountKind === "Business" && !t.isInternalTransfer;
    const isBusinessTax = (t: BankTransaction) =>
      t.amount < 0 && t.accountKind === "Business" && TAX_CATEGORIES.has(t.category);

    const budget = new Map<string, number>();
    unwithheldTransactions.forEach((t) => {
      if (isBusinessIncome(t)) budget.set(t.monthKey, (budget.get(t.monthKey) ?? 0) + t.amount);
    });

    const withheldByMonth = new Map<string, number>();
    const afterTax: BankTransaction[] = [];
    unwithheldTransactions.forEach((t) => {
      if (!isBusinessTax(t)) {
        afterTax.push(t);
        return;
      }
      const available = budget.get(t.monthKey) ?? 0;
      const withheld = Math.min(Math.abs(t.amount), available);
      budget.set(t.monthKey, available - withheld);
      withheldByMonth.set(t.monthKey, (withheldByMonth.get(t.monthKey) ?? 0) + withheld);
      const remaining = Math.abs(t.amount) - withheld;
      if (remaining > 0.005) afterTax.push({ ...t, amount: -remaining });
    });

    const toReduce = new Map(withheldByMonth);
    const result = afterTax.flatMap((t) => {
      const left = toReduce.get(t.monthKey) ?? 0;
      if (left <= 0 || !isBusinessIncome(t)) return [t];
      const cut = Math.min(left, t.amount);
      toReduce.set(t.monthKey, left - cut);
      return t.amount - cut > 0.005 ? [{ ...t, amount: t.amount - cut }] : [];
    });

    const total = [...withheldByMonth.values()].reduce((sum, value) => sum + value, 0);
    return { analyzedTransactions: result, taxTotal: total };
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

  const monthlyData = useMemo(() => {
    const grouped = new Map<string, { income: number; expense: number }>();

    analyzedTransactions.forEach((transaction) => {
      const current = grouped.get(transaction.monthKey) ?? { income: 0, expense: 0 };
      if (transaction.amount > 0) {
        current.income += transaction.amount;
      } else {
        current.expense += Math.abs(transaction.amount);
      }
      grouped.set(transaction.monthKey, current);
    });

    return [...grouped.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, value]) => ({
        month,
        income: Number(value.income.toFixed(2)),
        expense: Number(value.expense.toFixed(2)),
        net: Number((value.income - value.expense).toFixed(2)),
      }));
  }, [analyzedTransactions]);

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

  // How many months the statements really cover in the selected period, as a fraction (e.g. 2.5).
  // Counting "months with any rows" is wrong at the edges: the first month may hold only a business
  // account (personal statements start later) and the current month is only a few days old.
  // Coverage starts when personal statements start (business-only view: business statements) and
  // ends at the latest export.
  const averageMonths = useMemo(() => {
    const real = filteredAccounts.filter((account) => account.type === "bank");
    const personal = real.filter((account) => account.kind === "Personal");
    const starts = (personal.length ? personal : real).map((account) => account.periodStart).filter(Boolean) as string[];
    const ends = real.map((account) => account.exportDate).filter(Boolean) as string[];
    if (!starts.length || !ends.length) return Math.max(monthlyData.length, 1);
    const dataStart = starts.reduce((a, b) => (a < b ? a : b));
    const dataEnd = ends.reduce((a, b) => (a > b ? a : b));
    const from = range.start && range.start > dataStart ? range.start : dataStart;
    const to = range.end && range.end < dataEnd ? range.end : dataEnd;
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
    return days > 0 ? Math.max(days / (365.25 / 12), 1) : Math.max(monthlyData.length, 1);
  }, [filteredAccounts, range, monthlyData.length]);

  const avgMonthlySpend = useMemo(
    () => monthlyData.reduce((sum, item) => sum + item.expense, 0) / averageMonths,
    [monthlyData, averageMonths]
  );

  const avgMonthlyIncome = useMemo(
    () => monthlyData.reduce((sum, item) => sum + item.income, 0) / averageMonths,
    [monthlyData, averageMonths]
  );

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
    return {
      opening: Number(openingAtRange.toFixed(2)),
      closing: Number((openingAtRange + change).toFixed(2)),
      change: Number(change.toFixed(2)),
    };
  }, [balanceRows, filteredAccounts, range, restateBase, rateToBase]);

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
  }, [analyzedTransactions]);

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
    if (!previous) return { current, previous: null, drivers: [] };

    const categories = new Set([...current.byCategory.keys(), ...previous.byCategory.keys()]);
    const drivers = [...categories]
      .map((category) => {
        const now = current.byCategory.get(category) ?? 0;
        const before = previous.byCategory.get(category) ?? 0;
        return { category, current: now, previous: before, change: Number((now - before).toFixed(2)) };
      })
      .filter((driver) => Math.abs(driver.change) >= 0.01)
      .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));

    return { current, previous, drivers };
  }, [quarterlyData, selectedQuarterKey]);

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
      : `${range.start ?? (minDateISO || t("period.start"))} → ${range.end ?? maxDateISO}`;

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
  }, [spendingTransactions]);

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
  }, [spendingTransactions]);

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

  // Which expense categories moved most: last 3 calendar months vs the 3 before them.
  const categoryMovers = useMemo(() => {
    const months = [...new Set(spendingTransactions.map((transaction) => transaction.monthKey))].sort();
    const last = months.slice(-3);
    const previous = months.slice(-6, -3);
    const sparkMonths = months.slice(-6);
    const byCategory = new Map<string, Map<string, number>>();

    spendingTransactions.forEach((transaction) => {
      const group = groupOf(transaction.category);
      const series = byCategory.get(group) ?? new Map<string, number>();
      series.set(transaction.monthKey, (series.get(transaction.monthKey) ?? 0) + Math.abs(transaction.amount));
      byCategory.set(group, series);
    });

    const sum = (series: Map<string, number>, keys: string[]) => keys.reduce((acc, key) => acc + (series.get(key) ?? 0), 0);

    return [...byCategory.entries()]
      .map(([category, series]) => {
        // Monthly averages, so the numbers read like the rest of the dashboard.
        const now = sum(series, last) / Math.max(last.length, 1);
        const before = sum(series, previous) / Math.max(previous.length, 1);
        return {
          category,
          last: Number(now.toFixed(2)),
          change: Number((now - before).toFixed(2)),
          spark: sparkMonths.map((key) => series.get(key) ?? 0),
        };
      })
      .filter((item) => Math.abs(item.change) >= 1)
      .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  }, [spendingTransactions]);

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
    totals, monthlyData, averageMonths, monthDeltas, avgMonthlySpend, avgMonthlyIncome, avgMonthlyNet, periodBalance, runwayMonths,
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
