/**
 * Coverage, defined once for the dashboard and the agent tools: which account has data for which
 * days, which months are therefore complete, partial or empty, and which money the monthly averages
 * are made of.
 *
 * - Only bank accounts have statements. Cash, debt, deposit and investment entries never make a month
 *   partial, and neither does a bank account with fewer than three rows.
 * - The averaged span runs from the first personal statement row (business rows only without personal
 *   ones) to the newest export, clipped to the period, less the stretches no bank account has data for.
 *   Money dated elsewhere is counted in totals but not in averages.
 * - A month is partial when the span or one of its accounts does not reach over it.
 * - Monthly averages and every "what changed" figure are made of comparable months: whole months that
 *   are over, inside the period, with data from each account that matters. Money dated elsewhere is
 *   counted in totals only. With fewer than two such months, averages fall back to money over days.
 */
import { addDays, addMonths, endOfMonth, parseISO } from "date-fns";
import type { AccountSummary, BankTransaction } from "@/types/bank";
import { daysBetween, isoDay, monthlyTotals, type DateRange } from "./dashboard";
import { median, sum } from "./stats";

export interface Coverage {
  from: string;
  to: string;
}

export type MonthStatus = "complete" | "partial" | "empty";

export interface MonthPoint {
  month: string;
  income: number;
  expense: number;
  net: number;
  status: MonthStatus;
  /** `status === "complete"`. */
  complete: boolean;
}

export interface AccountData {
  account: AccountSummary;
  from: string;
  to: string;
  /** It held no money before its first row, so nothing earlier is missing. */
  opened: boolean;
  /** Empty now, or long silent with no balance to tell: nothing later is missing. */
  closed: boolean;
  /** Days this far from the first and last row are still covered: the account's usual quiet time. */
  slack: number;
  /** Long silences inside the data of a much used account. */
  holes: Coverage[];
  /** Months with rows, and the usual days from one row to the next. */
  activeMonths: Set<string>;
  gap: number;
}

/** A statement may start or end this many days inside a month and still cover it. */
const TOLERANCE_DAYS = 2;
const MIN_ROWS = 3;
/** Under this many covered days there is not one month to average. */
const MIN_MONTH_DAYS = 28;
const MIN_SLACK_DAYS = 7;
/** An account with this share of the monthly spending or income has to reach over a month compared. */
const IMPORTANT_SHARE = 0.2;
/** An account used this often has a month without any row only when a statement is missing. */
const REGULAR_GAP_DAYS = 10;
/** Fewer comparable months than this say nothing about a usual month. */
const MIN_COMPARABLE = 2;
/** Without a known balance, an account silent this long before the newest data is taken as closed. */
const CLOSED_AFTER_DAYS = 92;

const shift = (date: string, days: number): string => isoDay(addDays(parseISO(date), days));
const later = (a: string, b: string): string => (a > b ? a : b);
const earlier = (a: string, b: string): string => (a < b ? a : b);
const isZero = (amount: number): boolean => Math.abs(amount) < 0.005;

const usualGap = (dates: string[]): number => median(dates.slice(1).map((date, index) => daysBetween(dates[index], date) - 1));
/**
 * An account used nearly every day does not go quiet for a month: a silence that long is a statement
 * nobody uploaded. Needs enough days of data to know the habit.
 */
const DAILY_USE_GAP = 2;
const DAILY_USE_DATES = 20;
const MISSING_STATEMENT_DAYS = 26;
const longSilence = (dates: string[], otherwise: number): number =>
  dates.length >= DAILY_USE_DATES && usualGap(dates) <= DAILY_USE_GAP ? MISSING_STATEMENT_DAYS : otherwise;

/** Silences over the threshold between consecutive dates, with `margin` days cut off both sides. */
const silences = (dates: string[], minDays: number, factor: number, margin: number): Coverage[] => {
  const threshold = longSilence(dates, Math.max(minDays, usualGap(dates) * factor));
  return dates.slice(1).flatMap((date, index) =>
    daysBetween(dates[index], date) - 1 > threshold ? [{ from: shift(dates[index], margin), to: shift(date, -margin) }] : []
  );
};

const datesOf = (rows: BankTransaction[]): string[] => [...new Set(rows.map((row) => row.bookingDateISO))].sort();

const bankRows = (accounts: AccountSummary[], rows: BankTransaction[]): BankTransaction[] => {
  const ids = new Set(accounts.filter((account) => account.type === "bank").map((account) => account.id));
  return rows.filter((row) => !row.isPlanned && ids.has(row.accountId));
};

/**
 * The newest day the data reaches. A statement date of a rarely used account says nothing about the
 * others, so only accounts in regular use reach beyond their last row; an unused one reaches nowhere.
 */
const newestData = (accounts: AccountSummary[], real: BankTransaction[]): string => {
  const rows = new Map<string, { count: number; last: string }>();
  for (const row of real) {
    const seen = rows.get(row.accountId);
    rows.set(row.accountId, { count: (seen?.count ?? 0) + 1, last: later(seen?.last ?? "", row.bookingDateISO) });
  }
  const regular = [...rows.values()].some((item) => item.count >= MIN_ROWS);
  return accounts.reduce((max, account) => {
    const own = account.type === "bank" ? rows.get(account.id) : undefined;
    if (!own) return max;
    return later(max, !regular || own.count >= MIN_ROWS ? (account.exportDate ?? own.last) : own.last);
  }, "");
};

/** What each bank account's data reaches over. `rows` are all real rows, whatever the period. */
export const accountData = (accounts: AccountSummary[], rows: BankTransaction[]): AccountData[] => {
  const real = bankRows(accounts, rows);
  const byAccount = new Map<string, BankTransaction[]>();
  for (const row of real) {
    const list = byAccount.get(row.accountId);
    if (list) list.push(row);
    else byAccount.set(row.accountId, [row]);
  }
  const newest = newestData(accounts, real);

  return accounts.flatMap((account) => {
    const own = byAccount.get(account.id) ?? [];
    if (account.type !== "bank" || own.length < MIN_ROWS || !account.periodStart || !account.exportDate) return [];
    const dates = datesOf(own);
    const usual = usualGap(dates);
    const slack = Math.max(MIN_SLACK_DAYS, 2 * usual);
    const known = !account.balanceUnknown;
    return [
      {
        account,
        from: account.periodStart,
        to: account.exportDate,
        opened: known && isZero(account.startBalance),
        closed: known ? isZero(account.currentBalance) : daysBetween(account.exportDate, newest) - 1 > CLOSED_AFTER_DAYS,
        slack,
        // A rarely used account is quiet for months without any statement missing.
        holes: own.length >= real.length / 5 ? silences(dates, 62, 4, slack) : [],
        activeMonths: new Set(dates.map((date) => date.slice(0, 7))),
        gap: usual,
      },
    ];
  });
};

/** The statements' span within the range; null without bank statements or when the range misses them. */
const statementSpan = (accounts: AccountSummary[], real: BankTransaction[], range: DateRange): Coverage | null => {
  const bank = accounts.filter((account) => account.type === "bank");
  const personal = bank.filter((account) => account.kind === "Personal" && account.periodStart);
  const starts = (personal.length ? personal : bank).flatMap((account) => account.periodStart ?? []);
  const end = newestData(accounts, real);
  if (!starts.length || !end) return null;
  const from = later(starts.reduce(earlier), range.start ?? "");
  const to = range.end ? earlier(end, range.end) : end;
  return from <= to ? { from, to } : null;
};

const overlapDays = (a: Coverage, b: Coverage): number => {
  const from = later(a.from, b.from);
  const to = earlier(a.to, b.to);
  return from <= to ? daysBetween(from, to) : 0;
};

/** Calendar months from one `yyyy-MM` to another, inclusive. */
const monthsBetween = (first: string, last: string): string[] => {
  const months: string[] = [];
  for (let date = parseISO(`${first}-01`); isoDay(date).slice(0, 7) <= last; date = addMonths(date, 1)) {
    months.push(isoDay(date).slice(0, 7));
  }
  return months;
};

/** Whether the account's data misses the start or the end of a stretch, allowing `slack` quiet days. */
const startsLate = (item: AccountData, from: string, slack: number): boolean => !item.opened && shift(item.from, -slack) > from;
const endsShort = (item: AccountData, to: string, slack: number): boolean => !item.closed && shift(item.to, slack) < to;

/**
 * Bank accounts whose missing data would show as a change: those with a real part of the monthly
 * spending or income. The part is per month of the account's own data, so an account whose statements
 * stop early does not look unimportant for it.
 */
const importantAccounts = (data: AccountData[], counted: BankTransaction[], range: DateRange): AccountData[] => {
  const rates = data.map((item) => {
    const window = { from: later(item.from, range.start ?? ""), to: range.end ? earlier(item.to, range.end) : item.to };
    const months = window.from <= window.to ? Math.max(daysBetween(window.from, window.to) / (365.25 / 12), 1) : 1;
    let spent = 0;
    let received = 0;
    for (const row of counted) {
      if (row.accountId !== item.account.id || row.isPlanned) continue;
      if (row.amount < 0) spent -= row.amount;
      else received += row.amount;
    }
    return { item, spent: spent / months, received: received / months };
  });
  const spending = sum(rates.map((rate) => rate.spent));
  const income = sum(rates.map((rate) => rate.received));
  return rates
    .filter(
      (rate) =>
        (spending > 0 && rate.spent >= IMPORTANT_SHARE * spending) || (income > 0 && rate.received >= IMPORTANT_SHARE * income)
    )
    .map((rate) => rate.item);
};

/** An account left out of the comparison: its data stops at `after` (yyyy-MM-dd). */
export interface LeftOut {
  account: string;
  after: string;
}

export interface PeriodStats {
  /** Days behind the averages; null when there are no bank accounts and no rows, or the range misses the statements. */
  coverage: Coverage | null;
  /** Days of the coverage that some account has data for. */
  coveredDays: number;
  /** Set when the statements cover under a month: the "monthly" figures are then just those days' money. */
  shortDays: number | null;
  /** Every month of the covered time and of the counted rows, quiet ones included. */
  months: MonthPoint[];
  /** Months behind the averages: the comparable ones, else a fraction from the days of data (at least 1). */
  averageMonths: number;
  /** The counted rows that belong to that time: the only ones monthly figures are made of. */
  averaged: BankTransaction[];
  /** Names of accounts with no data for some part of the covered time. */
  missing: string[];
  /** Months (yyyy-MM) that are whole and alike enough to be compared and averaged, oldest first. */
  comparableMonths: string[];
  /** Accounts whose statements stop early, so that later months are not compared. */
  leftOut: LeftOut[];
  averagedIncome: number;
  averagedExpense: number;
  avgMonthlyIncome: number;
  avgMonthlyExpense: number;
}

/**
 * @param accounts accounts in scope
 * @param history all real rows, whatever the period and filters: they tell what data exists
 * @param range the selected period
 * @param counted the rows the totals are made of
 * @param today a month that is not over is never compared
 */
export const periodStats = (
  accounts: AccountSummary[],
  history: BankTransaction[],
  range: DateRange,
  counted: BankTransaction[],
  today: string = isoDay(new Date())
): PeriodStats => {
  const real = bankRows(accounts, history);
  const hasStatements = accounts.some((account) => account.type === "bank" && account.periodStart);
  const statements = statementSpan(accounts, real, range);
  const rowDates = datesOf(counted);
  const coverage = statements ?? (!hasStatements && rowDates.length ? { from: rowDates[0], to: rowDates.at(-1)! } : null);

  const holes = statements ? silences(datesOf(real), 45, 3, 1) : [];
  const data = statements ? accountData(accounts, history) : [];

  const overDays = statements
    ? counted.filter(
        (row) =>
          row.bookingDateISO >= statements.from &&
          row.bookingDateISO <= statements.to &&
          !holes.some((hole) => row.bookingDateISO >= hole.from && row.bookingDateISO <= hole.to)
      )
    : counted;
  const coveredDays = coverage
    ? daysBetween(coverage.from, coverage.to) - sum(holes.map((hole) => overlapDays(hole, coverage)))
    : 0;
  // Without statements the entries are all there is, so every calendar month they span counts.
  const overMonths = statements
    ? Math.max(coveredDays / (365.25 / 12), 1)
    : Math.max(rowDates.length ? monthsBetween(rowDates[0].slice(0, 7), rowDates.at(-1)!.slice(0, 7)).length : 0, 1);

  const totals = new Map(monthlyTotals(counted).map((item) => [item.month, item]));
  const keys = new Set(totals.keys());
  if (coverage) for (const month of monthsBetween(coverage.from.slice(0, 7), coverage.to.slice(0, 7))) keys.add(month);
  const missing = new Set<string>();

  const statusOf = (month: string): MonthStatus => {
    if (!coverage) return "partial";
    const first = `${month}-01`;
    const last = isoDay(endOfMonth(parseISO(first)));
    const inMonth = { from: later(first, coverage.from), to: earlier(last, coverage.to) };
    if (inMonth.from <= inMonth.to && !totals.has(month)) {
      if (sum(holes.map((hole) => overlapDays(hole, inMonth))) >= daysBetween(inMonth.from, inMonth.to)) return "empty";
    }
    const needed = { from: shift(first, TOLERANCE_DAYS), to: shift(last, -TOLERANCE_DAYS) };
    let complete = coverage.from <= needed.from && coverage.to >= needed.to && !holes.some((hole) => overlapDays(hole, needed));
    // Each account has to reach over its share of the covered part of the month.
    const from = later(needed.from, coverage.from);
    const to = earlier(needed.to, coverage.to);
    if (from <= to) {
      for (const item of data) {
        if (startsLate(item, from, item.slack) || endsShort(item, to, item.slack) || item.holes.some((hole) => overlapDays(hole, { from, to }))) {
          missing.add(item.account.accountAlias);
          complete = false;
        }
      }
    }
    return complete ? "complete" : "partial";
  };

  const months = [...keys].sort().map((month) => {
    const status = statusOf(month);
    return { ...(totals.get(month) ?? { month, income: 0, expense: 0, net: 0 }), status, complete: status === "complete" };
  });
  const left = new Map<string, string>();
  const important = statements ? importantAccounts(data, counted, range) : [];
  /** Whether a month can stand beside another one. */
  const comparable = (month: string): boolean => {
    const first = `${month}-01`;
    const last = isoDay(endOfMonth(parseISO(first)));
    // Not over yet, or cut by the period itself.
    if (last >= today || (range.start && range.start > first) || (range.end && range.end < last)) return false;
    // Without statements the entries are all there is.
    if (!statements) return true;
    const needed = { from: shift(first, TOLERANCE_DAYS), to: shift(last, -TOLERANCE_DAYS) };
    if (statements.from > needed.from || statements.to < needed.to || holes.some((hole) => overlapDays(hole, needed))) {
      return false;
    }
    let reached = true;
    for (const item of important) {
      // A sparse account's long quiet time would let a whole missing month pass.
      const slack = Math.min(item.slack, MIN_SLACK_DAYS);
      const short = endsShort(item, needed.to, slack);
      const silent = item.gap <= REGULAR_GAP_DAYS && !item.activeMonths.has(month) && needed.from >= item.from && needed.to <= item.to;
      if (short) left.set(item.account.accountAlias, item.to);
      if (short || silent || startsLate(item, needed.from, slack) || item.holes.some((hole) => overlapDays(hole, needed))) {
        reached = false;
      }
    }
    return reached;
  };
  const comparableMonths = (rowDates.length || statements ? [...keys].sort() : []).filter(comparable);

  // Whole months are what a monthly payment is made in; days of data are the last resort.
  const whole = comparableMonths.length >= MIN_COMPARABLE ? new Set(comparableMonths) : null;
  const averaged = whole ? counted.filter((row) => whole.has(row.monthKey)) : overDays;
  const averageMonths = whole ? whole.size : overMonths;
  const monthly = monthlyTotals(averaged);
  const averagedIncome = sum(monthly.map((item) => item.income));
  const averagedExpense = sum(monthly.map((item) => item.expense));

  return {
    comparableMonths,
    leftOut: [...left].map(([account, after]) => ({ account, after })),
    coverage,
    coveredDays,
    shortDays: statements && coveredDays < MIN_MONTH_DAYS ? coveredDays : null,
    months,
    averageMonths,
    averaged,
    missing: [...missing],
    averagedIncome,
    averagedExpense,
    avgMonthlyIncome: averagedIncome / averageMonths,
    avgMonthlyExpense: averagedExpense / averageMonths,
  };
};
