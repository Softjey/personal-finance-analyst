/** Spending and income by month, category, merchant or account, with the shape of payments and comparisons. */
import { addDays, addYears, parseISO } from "date-fns";
import { groupOf } from "@/lib/categories";
import { round2 } from "@/lib/currencies";
import { merchantName } from "@/lib/merchant";
import type { BankDataset, BankTransaction } from "@/types/bank";
import { daysBetween, isoDay } from "./dashboard";
import { mean, median, sum } from "./stats";
import { basisOf, buildView, convert, type View, type ViewFilters } from "./view";

export type Direction = "expense" | "income";
export type GroupBy = "none" | "month" | "category" | "group" | "merchant" | "account";

export const merchantOf = (row: BankTransaction): string => merchantName(row) || "Unknown merchant";
/** Statement text is untrusted; keep it short and in data fields only. */
export const clip = (text: string, max = 80): string => (text.length > max ? `${text.slice(0, max)}…` : text);

export const ofDirection = (rows: BankTransaction[], direction: Direction): BankTransaction[] =>
  rows.filter((row) => (direction === "expense" ? row.amount < 0 : row.amount > 0));

const totalBy = (rows: BankTransaction[], key: (row: BankTransaction) => string): Map<string, { total: number; count: number }> => {
  const groups = new Map<string, { total: number; count: number }>();
  for (const row of rows) {
    const entry = groups.get(key(row)) ?? { total: 0, count: 0 };
    entry.total += Math.abs(row.amount);
    entry.count += 1;
    groups.set(key(row), entry);
  }
  return groups;
};

const KEYS: Record<"category" | "group" | "merchant" | "account", (row: BankTransaction) => string> = {
  category: (row) => row.category,
  group: (row) => groupOf(row.category),
  merchant: merchantOf,
  account: (row) => row.accountAlias,
};

export const breakdown = (view: View, by: keyof typeof KEYS, direction: Direction, limit: number) => {
  const rows = ofDirection(view.analyzed, direction);
  const monthly = totalBy(ofDirection(view.averaged, direction), KEYS[by]);
  const total = sum(rows.map((row) => Math.abs(row.amount)));
  const sorted = [...totalBy(rows, KEYS[by])].sort((a, b) => b[1].total - a[1].total);
  const rest = sorted.slice(limit);
  return {
    items: sorted.slice(0, limit).map(([name, entry]) => ({
      name: clip(name),
      total: round2(entry.total),
      perMonth: round2((monthly.get(name)?.total ?? 0) / view.averageMonths),
      share: round2(entry.total / (total || 1)),
      count: entry.count,
    })),
    ...(rest.length ? { other: { names: rest.length, total: round2(sum(rest.map(([, entry]) => entry.total))) } } : {}),
  };
};

export const completeMonths = (view: View) => view.months.filter((month) => month.complete);

export const typicalMonth = (view: View, direction: Direction) => {
  const values = completeMonths(view).map((month) => month[direction]);
  if (!values.length) return { completeMonths: 0, note: "No fully covered month, so no typical month." };
  return {
    completeMonths: values.length,
    average: round2(mean(values)),
    median: round2(median(values)),
    min: round2(Math.min(...values)),
    max: round2(Math.max(...values)),
  };
};

/** How concentrated spending is, and how much of it is small purchases. */
export const paymentShape = (view: View, smallUnder: number) => {
  const payments = ofDirection(view.analyzed, "expense")
    .map((row) => ({ row, amount: Math.abs(row.amount) }))
    .sort((a, b) => b.amount - a.amount);
  if (!payments.length) return { count: 0 };
  const total = sum(payments.map((item) => item.amount));
  let running = 0;
  let half = 0;
  while (half < payments.length && running < total / 2) running += payments[half++].amount;
  const small = payments.filter((item) => item.amount < smallUnder);
  return {
    count: payments.length,
    median: round2(median(payments.map((item) => item.amount))),
    largestPaymentsMakingHalf: half,
    largestPaymentsMakingHalfShare: round2(half / payments.length),
    small: {
      under: round2(smallUnder),
      count: small.length,
      countShare: round2(small.length / payments.length),
      amountShare: round2(sum(small.map((item) => item.amount)) / total),
    },
    largest: payments.slice(0, 5).map(({ row, amount }) => ({
      date: row.bookingDateISO,
      amount: round2(amount),
      merchant: clip(merchantOf(row)),
      category: row.category,
    })),
  };
};

/** The default "small purchase" line: 20 EUR in the view's currency. */
export const defaultSmall = (dataset: BankDataset, currency: string): number => convert(dataset, 20, "EUR", currency);

/** The user's guess of monthly spending against the last 12 fully covered months. */
export const guessCheck = (view: View, guess: number) => {
  const months = completeMonths(view).slice(-12);
  const actual = view.avgMonthlyExpense;
  return {
    guess: round2(guess),
    actualPerMonth: round2(actual),
    difference: round2(actual - guess),
    differenceShare: guess ? round2((actual - guess) / guess) : null,
    monthsChecked: months.length,
    monthsWithinGuess: months.filter((month) => month.expense <= guess).length,
    monthsOver: months.filter((month) => month.expense > guess).map((month) => ({ month: month.month, expense: round2(month.expense) })),
  };
};

export type CompareWith = "previous" | "year_ago";

/** The same number of days before (or a year earlier), so the totals are directly comparable. */
export const compare = (
  dataset: BankDataset,
  filters: ViewFilters,
  view: View,
  against: CompareWith,
  direction: Direction,
  today?: string
) => {
  if (!view.range.start) {
    throw new Error("Comparison needs a period with a start, e.g. period '3m' or from/to.");
  }
  if (!view.coverage) throw new Error(`There is no statement data from ${view.range.start} to ${view.range.end ?? "today"} to compare.`);
  const { from, to } = view.coverage;
  const days = daysBetween(from, to);
  const shift =
    against === "previous"
      ? { from: isoDay(addDays(parseISO(from), -days)), to: isoDay(addDays(parseISO(from), -1)) }
      : { from: isoDay(addYears(parseISO(from), -1)), to: isoDay(addYears(parseISO(to), -1)) };
  const earlier = buildView(dataset, { ...filters, period: "custom", ...shift }, today);
  const coveredDays = earlier.coverage ? earlier.coveredDays : 0;

  const changes = (by: "group" | "merchant", limit: number) => {
    const now = totalBy(ofDirection(view.analyzed, direction), KEYS[by]);
    const before = totalBy(ofDirection(earlier.analyzed, direction), KEYS[by]);
    return [...new Set([...now.keys(), ...before.keys()])]
      .map((name) => {
        const current = now.get(name)?.total ?? 0;
        const previous = before.get(name)?.total ?? 0;
        return { name: clip(name), current: round2(current), previous: round2(previous), change: round2(current - previous) };
      })
      .filter((item) => Math.abs(item.change) >= 0.01)
      .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
      .slice(0, limit);
  };
  const current = direction === "expense" ? view.expense : view.income;
  const previous = direction === "expense" ? earlier.expense : earlier.income;

  // A year earlier can be a day shorter or longer (29 February).
  const expectedDays = daysBetween(shift.from, shift.to);

  return {
    current: { period: view.coverage, days, total: round2(current) },
    previous: { period: shift, daysWithData: coveredDays, total: round2(previous), rows: earlier.analyzed.length },
    change: round2(current - previous),
    changeShare: previous ? round2((current - previous) / previous) : null,
    ...(coveredDays < expectedDays
      ? { insufficient: `The earlier period has data for only ${coveredDays} of ${expectedDays} days; the change is not reliable.` }
      : earlier.missing.length || view.missing.length
        ? { insufficient: `No data for part of a period from: ${[...new Set([...earlier.missing, ...view.missing])].slice(0, 5).join(", ")}; the change is not reliable.` }
        : {}),
    byGroup: changes("group", 8),
    byMerchant: changes("merchant", 8),
  };
};

export const monthRows = (view: View) =>
  view.months.map((month) => ({
    month: month.month,
    income: round2(month.income),
    expense: round2(month.expense),
    net: round2(month.net),
    ...(month.status === "complete" ? {} : { [month.status]: true }),
  }));

export const totalsOf = (view: View) => ({
  income: round2(view.income),
  expense: round2(view.expense),
  net: round2(view.income - view.expense),
  avgMonthlyIncome: round2(view.avgMonthlyIncome),
  avgMonthlyExpense: round2(view.avgMonthlyExpense),
  savingsRate: view.income > 0 ? round2((view.income - view.expense) / view.income) : null,
});

export { basisOf };
