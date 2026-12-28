/** The chart source of a server-side view of the data, for the assistant tools. */
import { capitalSeries } from "@/lib/analytics/capital";
import { bucketsOf, spanDays, type Span } from "@/lib/analytics/steps";
import { fxOf, type View } from "@/lib/analytics/view";
import { round2 } from "@/lib/currencies";
import type { BankDataset } from "@/types/bank";
import type { ChartSource } from "./data";

export const sourceOfView = (dataset: BankDataset, view: View): ChartSource => {
  const ids = new Set(view.accounts.map((account) => account.id));
  // Rows in their own currencies: a past balance is converted at its own day's rate, not movement by movement.
  const own = dataset.transactions.filter((row) => ids.has(row.accountId));

  const dates = own.map((row) => row.bookingDateISO).sort();
  const from = view.range.start ?? dates[0];
  const last = dates.at(-1);
  const to = view.range.end && last && view.range.end > last ? last : (view.range.end ?? last);
  const span: Span | null = from && to && from <= to ? { from, to } : null;

  const steps = span ? bucketsOf(span, spanDays(span) > 750 ? "week" : "day") : [];
  // A period that starts after the last row has no steps: the balance stood where it is now.
  const { opening, closing } = span ? capitalSeries(view.accounts, own, steps, view.currency, fxOf(dataset)) : { opening: view.balance, closing: [] };
  const history = steps.map((bucket, index) => ({ date: bucket.to, balance: round2(closing[index] ?? opening) }));
  const end = history.at(-1)?.balance ?? round2(opening);

  return {
    currency: view.currency,
    rows: view.analyzed,
    averaged: view.averaged,
    averageMonths: view.averageMonths,
    months: view.months,
    comparableMonths: view.comparableMonths,
    span,
    balance: round2(view.balance),
    periodBalance: { opening: round2(opening), closing: end, change: round2(end - opening) },
    balanceHistory: history,
    runwayMonths: view.avgMonthlyExpense > 0 ? Math.max(view.balance, 0) / view.avgMonthlyExpense : null,
  };
};
