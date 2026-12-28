/**
 * The dashboard's row pipeline as pure functions: account toggles, scope filters, period, refund
 * netting, exclusions and tax withholding. The dashboard (`finance-context.tsx`) and the agent tools
 * both call these, so their figures cannot drift apart.
 */
import { addDays, endOfMonth, endOfQuarter, endOfWeek, endOfYear, format, parseISO, startOfMonth, startOfQuarter, startOfWeek, startOfYear, subDays, subMonths, subQuarters, subWeeks, subYears } from "date-fns";
import { rowGroup, TAX_CATEGORIES } from "@/lib/categories";
import { rateDate, type Fx } from "@/lib/fx";
import type { AccountKind, AccountSummary, BankTransaction } from "@/types/bank";

export const PERIOD_OPTIONS = [
  { id: "all" },
  { id: "this-week" },
  { id: "last-week" },
  { id: "30d" },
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

/** A listed period, or one calendar month as `m:yyyy-MM`. */
export type PeriodId = (typeof PERIOD_OPTIONS)[number]["id"] | `m:${string}`;

/** The month of an `m:yyyy-MM` period, else null. */
export const monthOfPeriod = (period: string): string | null => /^m:(\d{4}-(?:0[1-9]|1[0-2]))$/.exec(period)?.[1] ?? null;

export interface DateRange {
  start: string | null;
  end: string | null;
}

/** Weeks run from Monday to Sunday. */
const MONDAY = { weekStartsOn: 1 } as const;

export const isoDay = (date: Date): string => format(date, "yyyy-MM-dd");

/**
 * Named periods are calendar periods as of `todayISO`: "this month" is the month we are in, whether or
 * not the statements reach it. Rolling periods end today.
 */
export const computeRange = (period: PeriodId, todayISO: string, customFrom: string, customTo: string): DateRange => {
  if (period === "custom") return { start: customFrom || null, end: customTo || null };
  const month = monthOfPeriod(period);
  if (month) return { start: `${month}-01`, end: isoDay(endOfMonth(parseISO(`${month}-01`))) };
  if (period === "all") return { start: null, end: null };

  const anchor = parseISO(todayISO);
  const lastMonths = (count: number): DateRange => ({ start: isoDay(addDays(subMonths(anchor, count), 1)), end: todayISO });
  switch (period) {
    case "this-week":
    case "last-week": {
      const day = period === "this-week" ? anchor : subWeeks(anchor, 1);
      return { start: isoDay(startOfWeek(day, MONDAY)), end: isoDay(endOfWeek(day, MONDAY)) };
    }
    case "30d":
      return { start: isoDay(subDays(anchor, 29)), end: todayISO };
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
      return lastMonths(3);
    case "6m":
      return lastMonths(6);
    case "12m":
      return lastMonths(12);
    default:
      return { start: null, end: null };
  }
};

export const inRange = (rows: BankTransaction[], range: DateRange): BankTransaction[] => {
  if (!range.start && !range.end) return rows;
  return rows.filter((row) => (!range.start || row.bookingDateISO >= range.start) && (!range.end || row.bookingDateISO <= range.end));
};

export interface CapitalToggles {
  investments: boolean;
  debts: boolean;
  deposits: boolean;
}

export const DEFAULT_TOGGLES: CapitalToggles = { investments: false, debts: true, deposits: false };

export const visibleAccounts = (accounts: AccountSummary[], toggles: CapitalToggles): AccountSummary[] =>
  accounts.filter(
    (account) =>
      (toggles.investments || !account.isInvestment) &&
      (toggles.debts || !account.isDebt) &&
      (toggles.deposits || !account.isDeposit)
  );

/** With investments counted as capital, money sent to them is an internal transfer, not spending. */
export const modelRowsOf = (rows: BankTransaction[], accounts: AccountSummary[], investments: boolean): BankTransaction[] => {
  if (!investments || !accounts.some((account) => account.isInvestment)) return rows;
  return rows.map((row) =>
    row.category === "Investments" && row.amount < 0
      ? { ...row, category: "Internal Transfer" as const, isInternalTransfer: true }
      : row
  );
};

/**
 * Rows of hidden accounts must not leak into balances. A hidden deposit still shows the part the
 * landlord kept: that is real spending.
 */
export const visibleRows = (modelRows: BankTransaction[], shown: AccountSummary[], all: AccountSummary[]): BankTransaction[] => {
  const ids = new Set(shown.map((account) => account.id));
  const depositIds = new Set(all.filter((account) => account.isDeposit).map((account) => account.id));
  return modelRows.filter((row) => ids.has(row.accountId) || (depositIds.has(row.accountId) && !row.isInternalTransfer));
};

export interface ScopeFilter {
  /** The accounts picked by name (an empty list is none of them); null means all, narrowed by `kind` and `currency`. */
  accounts: AccountSummary[] | null;
  kind: "all" | AccountKind;
  currency: string;
}

export const scopedAccounts = (accounts: AccountSummary[], scope: ScopeFilter): AccountSummary[] => {
  if (scope.accounts) return scope.accounts;
  return accounts.filter((account) => {
    if (scope.kind !== "all" && account.kind !== scope.kind) return false;
    if (scope.currency !== "all" && account.currency !== scope.currency) return false;
    return true;
  });
};

/** In the "all currencies" view we restate every row in the base currency so totals are comparable. */
const toBaseRow = (row: BankTransaction, base: string, fx: Fx): BankTransaction => {
  if (row.currency === base) return row;
  // Not from the pivot amounts: those are rounded per row, so their sum drifts from the converted balance.
  const rate = fx.rate(row.currency, base, rateDate(row));
  return { ...row, amount: row.amount * rate, balanceAfter: row.balanceAfter * rate, currency: base, restated: { currency: row.currency, rate } };
};

/**
 * The currency the scope is shown in as it is: that of the picked accounts when they share one, or the
 * picked currency. Null when rows of several currencies have to be restated in the base one.
 */
export const scopeCurrency = (scope: ScopeFilter): string | null => {
  if (scope.accounts) {
    const [first] = scope.accounts;
    return first && scope.accounts.every((account) => account.currency === first.currency) ? first.currency : null;
  }
  return scope.currency === "all" ? null : scope.currency;
};

/** Picked accounts or one currency stay in their own currency; otherwise rows are restated in the base one. */
export const scopedRows = (
  rows: BankTransaction[],
  scope: ScopeFilter,
  baseCurrency: string,
  fx: Fx
): BankTransaction[] => {
  const picked = scope.accounts && new Set(scope.accounts.map((account) => account.id));
  const filtered = rows.filter((row) => {
    if (picked) return picked.has(row.accountId);
    if (scope.kind !== "all" && row.accountKind !== scope.kind) return false;
    return scope.currency === "all" || row.currency === scope.currency;
  });
  if (scopeCurrency(scope)) return filtered;
  return filtered.map((row) => toBaseRow(row, baseCurrency, fx));
};

/**
 * A refund reverses a purchase, so for analysis it is netted into that purchase instead of showing up
 * as extra income and extra spending. When the purchase is known but lies before the period (`known`
 * holds every row in scope), the refund lowers the period's other spending in the purchase's category,
 * the refund's own month first; what finds nothing to lower is left out, as it is not income either.
 * Those leftovers are added to `unused`, so the user can be told about them.
 *
 * Money back in the purchase's own currency is counted at the purchase's rate, so that a full refund
 * cancels it even when both are shown in another currency and the rate moved in between.
 */
export const netRefunds = (
  input: BankTransaction[],
  known: BankTransaction[] = input,
  unused: BankTransaction[] = []
): BankTransaction[] => {
  const present = new Map(input.map((row) => [row.id, row]));
  const all = known === input ? present : new Map(known.map((row) => [row.id, row]));
  const reduction = new Map<string, number>();
  const reduce = (original: BankTransaction, wanted: number): number => {
    const netted = Math.min(wanted, Math.abs(original.amount) - (reduction.get(original.id) ?? 0));
    reduction.set(original.id, (reduction.get(original.id) ?? 0) + netted);
    return netted;
  };
  // The other parts of split purchases: a refund of the purchase lowers them too.
  const parts = new Map<string, BankTransaction[]>();
  for (const row of all.values()) {
    if (row.split && row.id !== row.split.of && !row.isInternalTransfer) {
      parts.set(row.split.of, [...(parts.get(row.split.of) ?? []), row]);
    }
  }
  const rows: BankTransaction[] = [];
  /** Money back that lowers the spending of a category: of an earlier purchase, or one the person named. */
  const earlierPurchases: { refund: BankTransaction; original: Pick<BankTransaction, "category" | "isInternalTransfer" | "restated">; back: number }[] = [];
  /** Turns an amount at the refund's rate into one at the purchase's. */
  const atRateOf = (original: Pick<BankTransaction, "restated">, refund: BankTransaction): number =>
    original.restated && refund.restated && original.restated.currency === refund.restated.currency
      ? original.restated.rate / refund.restated.rate
      : 1;
  input.forEach((row) => {
    const original = row.refundOf ? all.get(row.refundOf) : undefined;
    // The part paid back; what is left of the row is ordinary income.
    const back = row.amount * (row.refundShare ?? 1);
    const keepRest = (netted: number) => {
      if (row.amount - netted > 0.005) rows.push({ ...row, amount: row.amount - netted });
    };
    if (row.refundCategory && row.amount > 0 && !row.isInternalTransfer) {
      earlierPurchases.push({ refund: row, original: { category: row.refundCategory, isInternalTransfer: false }, back });
      keepRest(back);
      return;
    }
    // A row the user marked as an own transfer (or whose purchase they did) is no longer a refund of it.
    if (
      !original ||
      original.amount >= 0 ||
      row.amount <= 0 ||
      original.isInternalTransfer !== row.isInternalTransfer
    ) {
      rows.push(row);
      return;
    }
    if (!present.has(original.id)) {
      // A purchase made after the period says nothing about it.
      if (original.bookingDateISO <= row.bookingDateISO) {
        // A split purchase was spent in several categories: each gets its share back.
        const shares = [original, ...(parts.get(original.id) ?? [])];
        const whole = shares.reduce((sum, part) => sum + Math.abs(part.amount), 0);
        const wanted = back * atRateOf(original, row);
        const covered = Math.min(wanted, whole);
        shares.forEach((part, at) => {
          const share = (covered * Math.abs(part.amount)) / whole + (at === 0 ? wanted - covered : 0);
          earlierPurchases.push({ refund: row, original: part, back: share });
        });
        keepRest(back);
      } else rows.push(row);
      return;
    }
    // Refund larger than the purchase (rare, FX): the surplus remains as ordinary income.
    const factor = atRateOf(original, row);
    let netted = reduce(original, back * factor);
    for (const part of parts.get(original.id) ?? []) netted += reduce(part, back * factor - netted);
    keepRest(netted / factor);
  });
  for (const { refund, original, back } of earlierPurchases) {
    const spending = input
      .filter((row) => row.amount < 0 && row.category === original.category && row.isInternalTransfer === original.isInternalTransfer)
      .sort((a, b) => Number(b.monthKey === refund.monthKey) - Number(a.monthKey === refund.monthKey) || b.bookingDateISO.localeCompare(a.bookingDateISO));
    let left = back;
    for (const row of spending) {
      if (left <= 0.005) break;
      left -= reduce(row, left);
    }
    // Filed like the purchase, so the same exclusions apply to it.
    if (left > 0.005) {
      unused.push({ ...refund, amount: left / atRateOf(original, refund), category: original.category, isInternalTransfer: original.isInternalTransfer });
    }
  }
  return rows.flatMap((row) => {
    const cut = reduction.get(row.id);
    if (!cut) return [row];
    const amount = row.amount + cut;
    return Math.abs(amount) > 0.005 ? [{ ...row, amount }] : [];
  });
};

export const applyExclusions = (
  rows: BankTransaction[],
  excludeInternalTransfers: boolean,
  excludedCategories: ReadonlySet<string>
): BankTransaction[] =>
  rows.filter((row) => {
    // A rule of the person leaves the row out of all analytics.
    if (row.excluded) return false;
    if (excludeInternalTransfers && row.isInternalTransfer) return false;
    return !excludedCategories.has(row.category) && !excludedCategories.has(rowGroup(row));
  });

/**
 * "Withhold taxes" is a company-only concept: company taxes paid from Business accounts are netted
 * against that month's Business income. Tax not covered by company income stays an expense.
 */
export const withholdTaxes = (rows: BankTransaction[]): { rows: BankTransaction[]; taxTotal: number } => {
  const isBusinessIncome = (row: BankTransaction) => row.amount > 0 && row.accountKind === "Business" && !row.isInternalTransfer;
  const isBusinessTax = (row: BankTransaction) =>
    row.amount < 0 && row.accountKind === "Business" && (TAX_CATEGORIES.has(row.category) || TAX_CATEGORIES.has(rowGroup(row)));

  const budget = new Map<string, number>();
  rows.forEach((row) => {
    if (isBusinessIncome(row)) budget.set(row.monthKey, (budget.get(row.monthKey) ?? 0) + row.amount);
  });

  const withheldByMonth = new Map<string, number>();
  const afterTax: BankTransaction[] = [];
  rows.forEach((row) => {
    if (!isBusinessTax(row)) {
      afterTax.push(row);
      return;
    }
    const available = budget.get(row.monthKey) ?? 0;
    const withheld = Math.min(Math.abs(row.amount), available);
    budget.set(row.monthKey, available - withheld);
    withheldByMonth.set(row.monthKey, (withheldByMonth.get(row.monthKey) ?? 0) + withheld);
    const remaining = Math.abs(row.amount) - withheld;
    if (remaining > 0.005) afterTax.push({ ...row, amount: -remaining });
  });

  const toReduce = new Map(withheldByMonth);
  const result = afterTax.flatMap((row) => {
    const left = toReduce.get(row.monthKey) ?? 0;
    if (left <= 0 || !isBusinessIncome(row)) return [row];
    const cut = Math.min(left, row.amount);
    toReduce.set(row.monthKey, left - cut);
    return row.amount - cut > 0.005 ? [{ ...row, amount: row.amount - cut }] : [];
  });

  return { rows: result, taxTotal: [...withheldByMonth.values()].reduce((sum, value) => sum + value, 0) };
};

export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

export const monthlyTotals = (rows: BankTransaction[]): { month: string; income: number; expense: number; net: number }[] => {
  const grouped = new Map<string, { income: number; expense: number }>();
  rows.forEach((row) => {
    const current = grouped.get(row.monthKey) ?? { income: 0, expense: 0 };
    if (row.amount > 0) current.income += row.amount;
    else current.expense += Math.abs(row.amount);
    grouped.set(row.monthKey, current);
  });
  return [...grouped.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, value]) => ({
      month,
      income: Number(value.income.toFixed(2)),
      expense: Number(value.expense.toFixed(2)),
      net: Number((value.income - value.expense).toFixed(2)),
    }));
};
