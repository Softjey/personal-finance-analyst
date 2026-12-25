/**
 * Comparisons of two stretches of time for the dashboard, treating partly covered months the way the
 * monthly averages do: an amount is divided by the months there is data for, not by calendar months.
 */
import { addDays, addMonths, endOfMonth, parseISO, subMonths } from "date-fns";
import { groupOf } from "@/lib/categories";
import type { BankTransaction } from "@/types/bank";
import type { Coverage, PeriodStats } from "./coverage";
import { daysBetween, isoDay } from "./dashboard";

type Data = Pick<PeriodStats, "coverage" | "months" | "averaged">;

const MONTH_DAYS = 365.25 / 12;
/** A window with less data than this is too thin to compare against. */
const MIN_DAYS = 28;

const overlap = (a: Coverage, b: Coverage): Coverage | null => {
  const from = a.from > b.from ? a.from : b.from;
  const to = a.to < b.to ? a.to : b.to;
  return from <= to ? { from, to } : null;
};

const monthWindow = (month: string): Coverage => ({ from: `${month}-01`, to: isoDay(endOfMonth(parseISO(`${month}-01`))) });

const coveredDays = (window: Coverage, { coverage, months }: Data): number => {
  const inside = coverage && overlap(window, coverage);
  if (!inside) return 0;
  const gaps = months
    .filter((month) => month.status === "empty")
    .map((month) => overlap(monthWindow(month.month), inside))
    .reduce((days, gap) => days + (gap ? daysBetween(gap.from, gap.to) : 0), 0);
  return daysBetween(inside.from, inside.to) - gaps;
};

/** Spending per category group in a window. */
const spending = (window: Coverage, rows: BankTransaction[]): Map<string, number> => {
  const groups = new Map<string, number>();
  for (const row of rows) {
    if (row.amount >= 0 || row.bookingDateISO < window.from || row.bookingDateISO > window.to) continue;
    groups.set(groupOf(row.category), (groups.get(groupOf(row.category)) ?? 0) - row.amount);
  }
  return groups;
};

/** Months of statements from which "nothing moved" means just that, not too little history. */
export const SHIFT_MONTHS = 4;

/** Monthly spending by group over the last three months of data against the three before them. */
export const categoryShifts = (data: Data): { category: string; last: number; change: number }[] => {
  if (!data.coverage) return [];
  const end = parseISO(data.coverage.to);
  const middle = subMonths(end, 3);
  const last = { from: isoDay(addDays(middle, 1)), to: data.coverage.to };
  const previous = { from: isoDay(addDays(subMonths(middle, 3), 1)), to: isoDay(middle) };
  const before = coveredDays(previous, data);
  if (before < MIN_DAYS) return [];
  const lastMonths = Math.max(coveredDays(last, data) / MONTH_DAYS, 1);
  const beforeMonths = Math.max(before / MONTH_DAYS, 1);
  const now = spending(last, data.averaged);
  const then = spending(previous, data.averaged);
  return [...new Set([...now.keys(), ...then.keys()])]
    .map((category) => {
      const value = (now.get(category) ?? 0) / lastMonths;
      return {
        category,
        last: Number(value.toFixed(2)),
        change: Number((value - (then.get(category) ?? 0) / beforeMonths).toFixed(2)),
      };
    })
    .filter((item) => Math.abs(item.change) >= 1)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
};

/** `key` is `yyyy-Qn`. */
const quarterMonths = (key: string): string[] => {
  const first = parseISO(`${key.slice(0, 4)}-${String(Number(key.slice(-1)) * 3 - 2).padStart(2, "0")}-01`);
  return [0, 1, 2].map((offset) => isoDay(addMonths(first, offset)).slice(0, 7));
};

/**
 * How two quarters are put side by side: whole totals when both are fully covered, otherwise
 * spending per month of data. `divisor` turns a quarter's total into the figure to show.
 */
export const quarterBasis = (keys: [string, string], data: Data): { perMonth: boolean; divisors: [number, number] } => {
  const complete = new Set(data.months.filter((month) => month.complete).map((month) => month.month));
  const perMonth = !keys.every((key) => quarterMonths(key).every((month) => complete.has(month)));
  const divisor = (key: string) => {
    if (!perMonth) return 1;
    const [first, , last] = quarterMonths(key);
    return Math.max(coveredDays({ from: monthWindow(first).from, to: monthWindow(last).to }, data) / MONTH_DAYS, 1);
  };
  return { perMonth, divisors: [divisor(keys[0]), divisor(keys[1])] };
};
