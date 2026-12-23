/** One filtered view of a dataset: what the dashboard would show with the same filters. */
import { addDays, addMonths, endOfMonth, parseISO, startOfMonth } from "date-fns";
import { CATEGORY_GROUPS, CATEGORY_COLORS } from "@/lib/categories";
import { round2, rateBetween } from "@/lib/currencies";
import type { AccountKind, AccountSummary, BankDataset, BankTransaction } from "@/types/bank";
import {
  applyExclusions,
  averageMonthsOf,
  computeRange,
  coverageOf,
  daysBetween,
  DEFAULT_TOGGLES,
  inRange,
  isoDay,
  modelRowsOf,
  monthlyTotals,
  netRefunds,
  scopedAccounts,
  scopedRows,
  visibleAccounts,
  visibleRows,
  withholdTaxes,
  type Coverage,
  type DateRange,
  type PeriodId,
  type ScopeFilter,
} from "./dashboard";

export interface ViewFilters {
  period?: PeriodId;
  /** yyyy-MM-dd; either of them makes the period custom. */
  from?: string;
  to?: string;
  /** Account id or exact name. */
  account?: string;
  /** Only accounts held in this currency. */
  accountCurrency?: string;
  accountKind?: AccountKind;
  /** Currency totals are restated in; the user's saved one by default. */
  currency?: string;
  includePlanned?: boolean;
  includeInvestments?: boolean;
  includeDebts?: boolean;
  includeDeposits?: boolean;
  includeInternalTransfers?: boolean;
  excludeCategories?: string[];
  withholdTaxes?: boolean;
}

export interface MonthPoint {
  month: string;
  income: number;
  expense: number;
  net: number;
  /** False when the statements cover only part of the month (beyond a two-day tolerance). */
  complete: boolean;
}

export interface View {
  currency: string;
  range: DateRange;
  /** Days the data covers inside the range; null when there are no bank accounts or no data there. */
  coverage: Coverage | null;
  /** Accounts in scope after all filters. */
  accounts: AccountSummary[];
  /** Bank rows in scope and period, as the Transactions list shows them. */
  rows: BankTransaction[];
  /** Rows the dashboard figures are computed from: refunds netted, exclusions and tax withholding applied. */
  analyzed: BankTransaction[];
  months: MonthPoint[];
  /** Fractional number of months behind the averages. */
  averageMonths: number;
  income: number;
  expense: number;
  avgMonthlyIncome: number;
  avgMonthlyExpense: number;
  /** Money on the accounts in scope right now. */
  balance: number;
  filters: Record<string, unknown>;
  warnings: string[];
}

const TOLERANCE_DAYS = 2;
const STALE_DAYS = 35;

export const convert = (dataset: BankDataset, amount: number, from: string, to: string): number =>
  amount * rateBetween(from, to, dataset.ratesToPivot);

export const findAccount = (accounts: AccountSummary[], wanted: string): AccountSummary => {
  const found =
    accounts.find((account) => account.id === wanted) ??
    accounts.find((account) => account.accountAlias.toLowerCase() === wanted.toLowerCase());
  if (!found) {
    throw new Error(
      `Unknown or hidden account: ${wanted}. Use get_overview for the list; investment and deposit accounts need includeInvestments or includeDeposits.`
    );
  }
  return found;
};

const CATEGORY_NAMES: readonly string[] = [...new Set([...Object.keys(CATEGORY_COLORS), ...Object.values(CATEGORY_GROUPS)])];

/** The exact spelling of a category or group; a misspelt one must not silently filter nothing. */
export const categoryName = (wanted: string): string => {
  const found = CATEGORY_NAMES.find((name) => name.toLowerCase() === wanted.toLowerCase());
  if (!found) throw new Error(`Unknown category: ${wanted}. Valid names: ${CATEGORY_NAMES.join(", ")}.`);
  return found;
};

/** Calendar months from one `yyyy-MM` to another, inclusive. */
const monthsBetween = (first: string, last: string): string[] => {
  const months: string[] = [];
  for (let date = parseISO(`${first}-01`); isoDay(date).slice(0, 7) <= last; date = addMonths(date, 1)) {
    months.push(isoDay(date).slice(0, 7));
  }
  return months;
};

const isComplete = (month: string, covered: Coverage | null): boolean => {
  if (!covered) return false;
  const first = startOfMonth(parseISO(`${month}-01`));
  return (
    covered.from <= isoDay(addDays(first, TOLERANCE_DAYS)) &&
    covered.to >= isoDay(addDays(endOfMonth(first), -TOLERANCE_DAYS))
  );
};

/** Every month of the covered time, including months without any money moving. */
const monthSeries = (rows: BankTransaction[], covered: Coverage | null): MonthPoint[] => {
  const totals = new Map(monthlyTotals(rows).map((item) => [item.month, item]));
  const keys = new Set(totals.keys());
  if (covered) for (const month of monthsBetween(covered.from.slice(0, 7), covered.to.slice(0, 7))) keys.add(month);
  return [...keys]
    .sort()
    .map((month) => ({ ...(totals.get(month) ?? { month, income: 0, expense: 0, net: 0 }), complete: isComplete(month, covered) }));
};

const spanOf = (rows: BankTransaction[]): Coverage | null =>
  rows.length ? { from: rows[0].bookingDateISO, to: rows.at(-1)!.bookingDateISO } : null;

export const buildView = (dataset: BankDataset, filters: ViewFilters = {}, today = isoDay(new Date())): View => {
  if (filters.from && filters.to && filters.from > filters.to) {
    throw new Error(`from (${filters.from}) is after to (${filters.to}).`);
  }
  const toggles = {
    investments: filters.includeInvestments ?? DEFAULT_TOGGLES.investments,
    debts: filters.includeDebts ?? DEFAULT_TOGGLES.debts,
    deposits: filters.includeDeposits ?? DEFAULT_TOGGLES.deposits,
  };
  const shown = visibleAccounts(dataset.accounts, toggles);
  const base = filters.currency ?? dataset.displayCurrency;
  const scope: ScopeFilter = {
    account: filters.account ? findAccount(shown, filters.account) : null,
    kind: filters.accountKind ?? "all",
    currency: filters.accountCurrency ?? "all",
  };
  const accounts = scopedAccounts(shown, scope);
  const currency = scope.account?.currency ?? (scope.currency !== "all" ? scope.currency : base);

  const model = modelRowsOf(dataset.transactions, dataset.accounts, toggles.investments);
  const all = visibleRows(model, shown, dataset.accounts);
  const scoped = scopedRows(
    filters.includePlanned ? all : all.filter((row) => !row.isPlanned),
    scope,
    base,
    dataset.ratesToPivot
  );
  const period: PeriodId = filters.from || filters.to ? "custom" : (filters.period ?? "all");
  const latest = scoped.reduce((max, row) => (row.bookingDateISO > max ? row.bookingDateISO : max), "");
  const range = computeRange(period, latest, filters.from ?? "", filters.to ?? "");
  const rows = inRange(scoped, range);

  const excluded = new Set((filters.excludeCategories ?? []).map(categoryName));
  let analyzed = applyExclusions(netRefunds(rows), !filters.includeInternalTransfers, excluded);
  const withholding = Boolean(filters.withholdTaxes) && dataset.accounts.some((account) => account.kind === "Business");
  if (withholding) analyzed = withholdTaxes(analyzed).rows;

  // Cash or debt accounts have no statements, so their rows alone show which days are covered.
  const coverage = coverageOf(accounts, range) ?? (accounts.some((account) => account.type === "bank") ? null : spanOf(analyzed));
  const months = monthSeries(analyzed, coverage);
  const averageMonths = averageMonthsOf(accounts, range, monthlyTotals(analyzed).length);
  const income = analyzed.reduce((total, row) => (row.amount > 0 ? total + row.amount : total), 0);
  const expense = Math.abs(analyzed.reduce((total, row) => (row.amount < 0 ? total + row.amount : total), 0));
  const monthly = monthlyTotals(analyzed);
  // A selected account or currency is already in its own currency; the all-currencies view converts.
  const restate = !scope.account && scope.currency === "all";
  const balance = accounts.reduce(
    (total, account) => total + (restate ? convert(dataset, account.currentBalance, account.currency, base) : account.currentBalance),
    0
  );

  const warnings: string[] = [];
  if (dataset.isDemo) warnings.push("Includes demo data.");
  const newest = accounts.reduce((max, account) => ((account.exportDate ?? "") > max ? account.exportDate! : max), "");
  if (newest && daysBetween(newest, today) - 1 > STALE_DAYS) warnings.push(`The newest data is from ${newest}.`);
  const behind = accounts.filter(
    (account) => account.type === "bank" && account.exportDate && daysBetween(account.exportDate, newest) - 1 > STALE_DAYS
  );
  if (behind.length) {
    warnings.push(
      `${behind.length} bank account(s) end over ${STALE_DAYS} days before the others, so recent months may be incomplete (see get_overview).`
    );
  }
  const partial = months.filter((month) => !month.complete).map((month) => month.month);
  if (partial.length) warnings.push(`Partly covered months: ${partial.slice(0, 6).join(", ")}${partial.length > 6 ? " …" : ""}.`);
  // As on the dashboard, such rows are in the totals while their days are not in the month count.
  const outside = coverage ? analyzed.filter((row) => row.bookingDateISO < coverage.from || row.bookingDateISO > coverage.to) : [];
  if (outside.length) {
    warnings.push(
      `${outside.length} counted row(s) are dated outside ${coverage!.from} to ${coverage!.to}, the period behind the averages, so monthly averages are too high.`
    );
  }
  if (filters.includePlanned) warnings.push("Includes planned (not yet real) rows.");

  return {
    currency,
    range,
    coverage,
    accounts,
    rows,
    analyzed,
    months,
    averageMonths,
    income,
    expense,
    avgMonthlyIncome: monthly.reduce((total, item) => total + item.income, 0) / averageMonths,
    avgMonthlyExpense: monthly.reduce((total, item) => total + item.expense, 0) / averageMonths,
    balance,
    filters: {
      period,
      ...Object.fromEntries(Object.entries({ ...filters, period: undefined }).filter(([, value]) => value !== undefined)),
      internalTransfers: filters.includeInternalTransfers ? "included" : "excluded",
      capital: toggles,
    },
    warnings,
  };
};

/** The rows as the bank has them (refunds not netted, transfers listed), with only the category exclusions applied. */
export const bankView = (view: View, excludeCategories: string[] = []): View => ({
  ...view,
  rows: applyExclusions(view.rows, false, new Set(excludeCategories.map(categoryName))),
  filters: { ...view.filters, internalTransfers: "listed and marked", withholdTaxes: undefined },
});

/** What every result states about its own basis. */
export const basisOf = (view: View, rowCount = view.analyzed.length) => ({
  period: view.coverage ?? { from: view.range.start, to: view.range.end },
  currency: view.currency,
  filters: view.filters,
  rows: rowCount,
  months: round2(view.averageMonths),
  ...(view.warnings.length ? { warnings: view.warnings } : {}),
});
