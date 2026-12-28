/**
 * The one way to convert money between currencies. A past amount is converted at the rate of its own
 * date; anything undated (current balances, planned payments) and anything dated today or later at
 * today's rate. Rates are "EUR per 1 unit". Browser safe.
 */
import { format } from "date-fns";

export type Rates = Record<string, number>;

/** Past rates day by day: `rates[currency][n]` is the one in force `n` days after `from`. */
export interface RateHistory {
  from: string;
  rates: Record<string, number[]>;
}

export interface Fx {
  /** Multiplier from one currency into another on `date` (yyyy-MM-dd); today's without a date. */
  rate(from: string, to: string, date?: string): number;
  convert(amount: number, from: string, to: string, date?: string): number;
}

export const createFx = (latest: Rates, history?: RateHistory, today: string = format(new Date(), "yyyy-MM-dd")): Fx => {
  const start = history ? Date.parse(history.from) : 0;
  const perUnit = (currency: string, date?: string): number => {
    const series = date && date < today ? history?.rates[currency] : undefined;
    if (!series?.length || !date) return latest[currency] ?? 1;
    const index = Math.round((Date.parse(date) - start) / 86_400_000);
    return series[Math.min(Math.max(index, 0), series.length - 1)];
  };
  const rate = (from: string, to: string, date?: string): number => (from === to ? 1 : perUnit(from, date) / perUnit(to, date));
  return { rate, convert: (amount, from, to, date) => amount * rate(from, to, date) };
};

/** The date whose rate applies to a row: none, so today's, for a planned payment. */
export const rateDate = (row: { bookingDateISO: string; isPlanned: boolean }): string | undefined =>
  row.isPlanned ? undefined : row.bookingDateISO;
