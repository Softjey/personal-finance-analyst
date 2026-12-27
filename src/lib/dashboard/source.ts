/** The chart source of a server-side view of the data, for the assistant tools. */
import { convert, type View } from "@/lib/analytics/view";
import { balanceSeries, bucketsOf, spanDays, type Span } from "@/lib/analytics/steps";
import { round2 } from "@/lib/currencies";
import type { BankDataset } from "@/types/bank";
import type { ChartSource } from "./data";

export const sourceOfView = (dataset: BankDataset, view: View): ChartSource => {
  const ids = new Set(view.accounts.map((account) => account.id));
  const moves = dataset.transactions
    .filter((row) => ids.has(row.accountId) && !row.isPlanned)
    .map((row) => (row.currency === view.currency ? row : { ...row, amount: convert(dataset, row.amount, row.currency, view.currency) }));
  const start = view.accounts.reduce((sum, account) => sum + convert(dataset, account.startBalance, account.currency, view.currency), 0);

  const dates = moves.map((row) => row.bookingDateISO).sort();
  const from = view.range.start ?? dates[0];
  const last = dates.at(-1);
  const to = view.range.end && last && view.range.end > last ? last : (view.range.end ?? last);
  const span: Span | null = from && to && from <= to ? { from, to } : null;

  const steps = span ? bucketsOf(span, spanDays(span) > 750 ? "week" : "day") : [];
  const { opening, closing } = balanceSeries(start, moves, steps);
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
