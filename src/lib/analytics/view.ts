/** One filtered view of a dataset: what the dashboard would show with the same filters. */
import { rowGroup } from "@/lib/categories";
import { createCatalog } from "@/lib/personal/catalog";
import type { CatalogData } from "@/lib/personal/types";
import { round2 } from "@/lib/currencies";
import { createFx, type Fx } from "@/lib/fx";
import type { AccountKind, AccountSummary, BankDataset, BankTransaction } from "@/types/bank";
import {
  applyExclusions,
  computeRange,
  daysBetween,
  DEFAULT_TOGGLES,
  inRange,
  isoDay,
  modelRowsOf,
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
} from "./dashboard";
import { periodStats, type Coverage, type LeftOut, type MonthPoint, type MonthStatus } from "./coverage";

export type { MonthPoint } from "./coverage";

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

export interface View {
  currency: string;
  range: DateRange;
  /** Days behind the averages; null when the range misses the statements. */
  coverage: Coverage | null;
  /** How many of those days have data. */
  coveredDays: number;
  /** Accounts in scope after all filters. */
  accounts: AccountSummary[];
  /** Bank rows in scope and period, as the Transactions list shows them. */
  rows: BankTransaction[];
  /** Rows the dashboard figures are computed from: refunds netted, exclusions and tax withholding applied. */
  analyzed: BankTransaction[];
  /** The analyzed rows that belong to the covered time: monthly figures are made of these only. */
  averaged: BankTransaction[];
  catalog?: CatalogData;
  /** Accounts without data for part of the covered time. */
  missing: string[];
  months: MonthPoint[];
  /** Whole months the averages and comparisons are made of (yyyy-MM). */
  comparableMonths: string[];
  /** Accounts whose statements stop early, so later months are not compared. */
  leftOut: LeftOut[];
  /** Months behind the averages. */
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

const STALE_DAYS = 35;

const converters = new WeakMap<BankDataset, Fx>();

/** One converter per dataset: tables convert row by row. */
export const fxOf = (dataset: BankDataset): Fx => {
  let fx = converters.get(dataset);
  if (!fx) converters.set(dataset, (fx = createFx(dataset.ratesToPivot, dataset.rateHistory)));
  return fx;
};

/** At the rate of `date`, or today's without one. */
export const convert = (dataset: BankDataset, amount: number, from: string, to: string, date?: string): number =>
  fxOf(dataset).convert(amount, from, to, date);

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

/** The id of a category or group given by id or by the person's own name; a misspelt one must not silently filter nothing. */
export const categoryId = (wanted: string, catalog?: CatalogData): string => {
  const data = catalog ?? createCatalog();
  const known = [...data.groups, ...data.categories.filter((category) => !category.removed)];
  const lower = wanted.toLowerCase();
  const found =
    known.find((item) => item.name?.toLowerCase() === lower) ?? known.find((item) => item.id.toLowerCase() === lower);
  if (!found) {
    throw new Error(`Unknown category: ${wanted}. Valid names: ${[...new Set(known.map((item) => item.name ?? item.id))].join(", ")}.`);
  }
  return found.id;
};

const displayName = (id: string, catalog?: CatalogData): string =>
  catalog?.categories.find((category) => category.id === id)?.name ?? catalog?.groups.find((group) => group.id === id)?.name ?? id;

/** The name results show for a category or group the caller asked about. */
export const categoryName = (wanted: string, catalog?: CatalogData): string => displayName(categoryId(wanted, catalog), catalog);

/** Rows as results show them: the person's own names instead of ids. */
const named = (rows: BankTransaction[], catalog?: CatalogData): BankTransaction[] => {
  if (!catalog) return rows;
  const names = new Map<string, string>();
  for (const item of [...catalog.groups, ...catalog.categories]) if (item.name) names.set(item.id, item.name);
  if (names.size === 0) return rows;
  return rows.map((row) => ({
    ...row,
    category: names.get(row.category) ?? row.category,
    categoryGroup: names.get(rowGroup(row)) ?? rowGroup(row),
  }));
};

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
    accounts: filters.account ? [findAccount(shown, filters.account)] : null,
    kind: filters.accountKind ?? "all",
    currency: filters.accountCurrency ?? "all",
  };
  const accounts = scopedAccounts(shown, scope);
  const currency = scopeCurrency(scope) ?? base;

  const model = modelRowsOf(dataset.transactions, dataset.accounts, toggles.investments);
  const all = visibleRows(model, shown, dataset.accounts);
  const scoped = scopedRows(
    filters.includePlanned ? all : all.filter((row) => !row.isPlanned),
    scope,
    base,
    fxOf(dataset)
  );
  const period: PeriodId = filters.from || filters.to ? "custom" : (filters.period ?? "all");
  const range = computeRange(period, today, filters.from ?? "", filters.to ?? "");
  const rows = inRange(scoped, range);

  const excluded = new Set((filters.excludeCategories ?? []).map((wanted) => categoryId(wanted, dataset.catalog)));
  const unused: BankTransaction[] = [];
  let analyzed = applyExclusions(netRefunds(rows, scoped, unused), !filters.includeInternalTransfers, excluded);
  const withholding = Boolean(filters.withholdTaxes) && dataset.accounts.some((account) => account.kind === "Business");
  if (withholding) analyzed = withholdTaxes(analyzed).rows;

  const income = analyzed.reduce((total, row) => (row.amount > 0 ? total + row.amount : total), 0);
  const expense = Math.abs(analyzed.reduce((total, row) => (row.amount < 0 ? total + row.amount : total), 0));
  const stats = periodStats(accounts, dataset.transactions, range, analyzed, today);
  // A selected account or currency is already in its own currency; the all-currencies view converts.
  const restate = scopeCurrency(scope) === null;
  const balance = accounts.reduce(
    (total, account) => total + (restate ? convert(dataset, account.currentBalance, account.currency, base) : account.currentBalance),
    0
  );

  const warnings: string[] = [];
  if (dataset.isDemo) warnings.push("Includes demo data.");
  const newest = accounts.reduce((max, account) => ((account.exportDate ?? "") > max ? account.exportDate! : max), "");
  if (newest && daysBetween(newest, today) - 1 > STALE_DAYS) warnings.push(`The newest data is from ${newest}.`);
  if (stats.missing.length) {
    warnings.push(
      `No data for part of the period from: ${stats.missing.slice(0, 5).join(", ")}, so those months are incomplete (see get_overview).`
    );
  }
  const list = (status: MonthStatus) => {
    const found = stats.months.filter((month) => month.status === status).map((month) => month.month);
    return found.length ? `${found.slice(0, 6).join(", ")}${found.length > 6 ? " …" : ""}` : "";
  };
  if (list("partial")) warnings.push(`Partly covered months: ${list("partial")}.`);
  if (list("empty")) warnings.push(`Months without any data, left out of the averages: ${list("empty")}.`);
  if (!rows.length && scoped.length && range.start) {
    const latest = scoped.reduce((max, row) => (!row.isPlanned && row.bookingDateISO > max ? row.bookingDateISO : max), "");
    if (latest) {
      warnings.push(`No transactions from ${range.start} to ${range.end ?? today}. The latest ones are from ${latest}.`);
    }
  }
  const whole = stats.comparableMonths;
  for (const item of stats.leftOut) {
    warnings.push(`Months after ${item.after} are not compared: ${item.account} has no later statement.`);
  }
  const outside = analyzed.length - stats.averaged.length;
  if (outside && whole.length >= 2) {
    warnings.push(
      `Monthly figures are the average of ${whole.length} full months between ${whole[0]} and ${whole.at(-1)}; ${outside} row(s) of other dates are in the totals only.`
    );
  } else if (outside) {
    warnings.push(
      `${outside} counted row(s) are dated when no statement covers (the averages rest on ${stats.coverage!.from} to ${stats.coverage!.to}): they are in the totals, not in the monthly averages.`
    );
  }
  const unusedRefunds = applyExclusions(unused, !filters.includeInternalTransfers, excluded).reduce((total, row) => total + row.amount, 0);
  if (unusedRefunds) {
    warnings.push(
      `Refunds of purchases made before this period exceed the spending in their categories: ${round2(unusedRefunds)} ${currency} is in neither spending nor income.`
    );
  }
  if (stats.shortDays !== null) {
    warnings.push(`Only ${stats.shortDays} days of data: the monthly figures are just the money of those days, not a full month.`);
  }
  if (filters.includePlanned) warnings.push("Includes planned (not yet real) rows.");

  return {
    catalog: dataset.catalog,
    currency,
    range,
    coverage: stats.coverage,
    coveredDays: stats.coveredDays,
    accounts,
    rows: named(rows, dataset.catalog),
    analyzed: named(analyzed, dataset.catalog),
    averaged: named(stats.averaged, dataset.catalog),
    missing: stats.missing,
    months: stats.months,
    comparableMonths: stats.comparableMonths,
    leftOut: stats.leftOut,
    averageMonths: stats.averageMonths,
    income,
    expense,
    avgMonthlyIncome: stats.avgMonthlyIncome,
    avgMonthlyExpense: stats.avgMonthlyExpense,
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
  rows: applyExclusions(view.rows, false, new Set(excludeCategories.map((wanted) => categoryName(wanted, view.catalog)))),
  filters: { ...view.filters, internalTransfers: "listed and marked", withholdTaxes: undefined },
});

/** The switches of the dashboard's filter bar, as these figures used them. */
export const countingOf = (view: View) => {
  const capital = view.filters.capital as { investments: boolean; debts: boolean; deposits: boolean };
  return {
    planned: view.filters.includePlanned === true,
    investments: capital.investments,
    debts: capital.debts,
    deposits: capital.deposits,
    companyTaxes: view.filters.withholdTaxes === true,
    internalTransfers: view.filters.internalTransfers,
  };
};

/** What every result states about its own basis. */
export const basisOf = (view: View, rowCount = view.analyzed.length) => ({
  counting: countingOf(view),
  period: view.coverage ?? { from: view.range.start, to: view.range.end },
  currency: view.currency,
  filters: view.filters,
  rows: rowCount,
  months: round2(view.averageMonths),
  ...(view.warnings.length ? { warnings: view.warnings } : {}),
});
