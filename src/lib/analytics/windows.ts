/**
 * Comparisons of two stretches of time for the dashboard, made of comparable months only (see
 * coverage.ts), so that a payment made once a month is not a change and missing data is not a saving.
 */
import { groupOf } from "@/lib/categories";
import type { BankTransaction } from "@/types/bank";
import type { PeriodStats } from "./coverage";

/** `yyyy-MM` to `yyyy-Qn`. */
export const quarterOfMonth = (month: string): string => `${month.slice(0, 4)}-Q${Math.ceil(Number(month.slice(5, 7)) / 3)}`;

const spending = (months: Set<string>, rows: BankTransaction[]): Map<string, number> => {
  const groups = new Map<string, number>();
  for (const row of rows) {
    if (row.amount >= 0 || !months.has(row.monthKey)) continue;
    groups.set(groupOf(row.category), (groups.get(groupOf(row.category)) ?? 0) - row.amount);
  }
  return groups;
};

/** Comparable months from which "nothing moved" means just that, not too little history. */
export const SHIFT_MONTHS = 4;

/** The months a shift is measured between: the last three comparable ones and the three before, or two and two. */
export const shiftMonths = (comparable: string[]): { last: string[]; previous: string[] } | null => {
  if (comparable.length < SHIFT_MONTHS) return null;
  const size = comparable.length >= 6 ? 3 : 2;
  return { last: comparable.slice(-size), previous: comparable.slice(-2 * size, -size) };
};

/** Monthly spending by group over the last comparable months against the ones before them. */
export const categoryShifts = (
  data: Pick<PeriodStats, "comparableMonths" | "averaged">
): { category: string; last: number; change: number }[] => {
  const windows = shiftMonths(data.comparableMonths);
  if (!windows) return [];
  const size = windows.last.length;
  const now = spending(new Set(windows.last), data.averaged);
  const then = spending(new Set(windows.previous), data.averaged);
  return [...new Set([...now.keys(), ...then.keys()])]
    .map((category) => {
      const value = (now.get(category) ?? 0) / size;
      return {
        category,
        last: Number(value.toFixed(2)),
        change: Number((value - (then.get(category) ?? 0) / size).toFixed(2)),
      };
    })
    .filter((item) => Math.abs(item.change) >= 1)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
};

/**
 * How two quarters are put side by side, from their comparable months only (the rows given to a quarter
 * must be those months'): whole totals when both have all three, otherwise spending per month.
 * `divisor` turns a quarter's total into the figure to show. A quarter with no such month is not offered.
 */
export const quarterBasis = (
  keys: [string, string],
  data: Pick<PeriodStats, "comparableMonths">
): { perMonth: boolean; divisors: [number, number] } => {
  const count = (key: string) => data.comparableMonths.filter((month) => quarterOfMonth(month) === key).length;
  const counts: [number, number] = [count(keys[0]), count(keys[1])];
  const perMonth = !counts.every((months) => months === 3);
  return { perMonth, divisors: perMonth ? [counts[0] || 1, counts[1] || 1] : [1, 1] };
};
