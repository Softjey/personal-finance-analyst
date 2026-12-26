/**
 * The time step of a chart (day, week, month or quarter) and the buckets of a period. Days are
 * `yyyy-MM-dd` strings and all arithmetic is done in UTC, so no time zone can move a day.
 */
import type { BankTransaction } from "@/types/bank";

export const STEPS = ["day", "week", "month", "quarter"] as const;
export type Step = (typeof STEPS)[number];

export interface Span {
  from: string;
  to: string;
}

export interface Bucket {
  /** The day, the Monday of the week, `yyyy-MM` or `yyyy-Qn`. */
  key: string;
  /** The days of the step that lie inside the period. */
  from: string;
  to: string;
  /** The period (or the data) covers only part of the step. */
  partial: boolean;
}

const DAY = 86_400_000;
const toIso = (time: number): string => new Date(time).toISOString().slice(0, 10);
export const shiftDays = (day: string, count: number): string => toIso(Date.parse(day) + count * DAY);
export const spanDays = ({ from, to }: Span): number => Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1;

const firstDay = (day: string, step: Step): string => {
  if (step === "day") return day;
  if (step === "week") return shiftDays(day, -((new Date(Date.parse(day)).getUTCDay() + 6) % 7));
  const month = step === "month" ? Number(day.slice(5, 7)) : Math.floor((Number(day.slice(5, 7)) - 1) / 3) * 3 + 1;
  return `${day.slice(0, 4)}-${String(month).padStart(2, "0")}-01`;
};

const lastDay = (first: string, step: Step): string => {
  if (step === "day") return first;
  if (step === "week") return shiftDays(first, 6);
  // Day 0 of the month after the last one of the step.
  return toIso(Date.UTC(Number(first.slice(0, 4)), Number(first.slice(5, 7)) - 1 + (step === "month" ? 1 : 3), 0));
};

export const bucketKey = (day: string, step: Step): string => {
  if (step === "day") return day;
  if (step === "week") return firstDay(day, step);
  if (step === "month") return day.slice(0, 7);
  return `${day.slice(0, 4)}-Q${Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1}`;
};

/**
 * Every step of the span in order, those without any data included. `incomplete` lists months the
 * statements do not cover in full: months and quarters holding one are partial too.
 */
export const bucketsOf = (span: Span, step: Step, incomplete: readonly string[] = []): Bucket[] => {
  const buckets: Bucket[] = [];
  for (let start = firstDay(span.from, step); start <= span.to; ) {
    const end = lastDay(start, step);
    const from = start < span.from ? span.from : start;
    const to = end > span.to ? span.to : end;
    const gap =
      (step === "month" || step === "quarter") && incomplete.some((month) => month >= start.slice(0, 7) && month <= end.slice(0, 7));
    buckets.push({ key: bucketKey(start, step), from, to, partial: from !== start || to !== end || gap });
    start = shiftDays(end, 1);
  }
  return buckets;
};

/** Up to about five weeks by day, up to about half a year by week, up to about three years by month. */
export const autoStep = (span: Span): Step => {
  const days = spanDays(span);
  if (days <= 38) return "day";
  if (days <= 190) return "week";
  return days <= 1100 ? "month" : "quarter";
};

/** The steps worth offering: more than one point, and not so many that nothing can be read. */
export const stepsFor = (span: Span): Step[] => {
  const days = spanDays(span);
  const auto = autoStep(span);
  const fits: Record<Step, boolean> = {
    day: days <= 190,
    week: days > 7 && days <= 750,
    month: bucketsOf(span, "month").length > 1,
    quarter: bucketsOf(span, "quarter").length > 1,
  };
  return STEPS.filter((step) => step === auto || fits[step]);
};

export interface Flow {
  income: number;
  expense: number;
  net: number;
}

/** Money in and out per bucket; a bucket without rows is zero. Rows outside the buckets are not counted. */
export const flowSeries = (rows: BankTransaction[], buckets: Bucket[], step: Step): (Bucket & Flow)[] => {
  const byKey = new Map(buckets.map((bucket) => [bucket.key, { ...bucket, income: 0, expense: 0, net: 0 }]));
  for (const row of rows) {
    const entry = byKey.get(bucketKey(row.bookingDateISO, step));
    if (!entry) continue;
    if (row.amount > 0) entry.income += row.amount;
    else entry.expense -= row.amount;
    entry.net += row.amount;
  }
  return [...byKey.values()];
};

/** Spending of each category per bucket, biggest category first. */
export const spendSeries = (rows: BankTransaction[], buckets: Bucket[], step: Step): { category: string; values: number[]; total: number }[] => {
  const index = new Map(buckets.map((bucket, position) => [bucket.key, position]));
  const byCategory = new Map<string, number[]>();
  for (const row of rows) {
    const position = index.get(bucketKey(row.bookingDateISO, step));
    if (row.amount >= 0 || position === undefined) continue;
    const values = byCategory.get(row.category) ?? buckets.map(() => 0);
    values[position] -= row.amount;
    byCategory.set(row.category, values);
  }
  return [...byCategory.entries()]
    .map(([category, values]) => ({ category, values, total: values.reduce((sum, value) => sum + value, 0) }))
    .sort((a, b) => b.total - a.total);
};

/**
 * The balance at the end of each bucket, carried over steps without movements. `start` is the balance
 * before the first of all `rows`; `opening` is the one before the first bucket.
 */
export const balanceSeries = (start: number, rows: BankTransaction[], buckets: Bucket[]): { opening: number; closing: number[] } => {
  const sorted = [...rows].sort((a, b) => a.bookingDateISO.localeCompare(b.bookingDateISO));
  let balance = start;
  let next = 0;
  const upTo = (day: string) => {
    while (next < sorted.length && sorted[next].bookingDateISO <= day) balance += sorted[next++].amount;
    return balance;
  };
  const opening = buckets.length ? upTo(shiftDays(buckets[0].from, -1)) : start;
  return { opening, closing: buckets.map((bucket) => upTo(bucket.to)) };
};
