/** The period of the period picker, how it is written in the address and what it is called. */
import { computeRange, isoDay, monthOfPeriod, PERIOD_OPTIONS, type DateRange, type PeriodId } from "@/lib/analytics/dashboard";
import type { QueryPatch } from "@/lib/query-state";

export interface PeriodValue {
  period: PeriodId;
  /** `yyyy-MM-dd`; only a custom range has them. */
  from: string;
  to: string;
}

export const periodOf = (period: PeriodId, from = "", to = ""): PeriodValue => ({ period, from, to });

/** The picker's list, in the groups it is drawn in. */
export const PERIOD_GROUPS: readonly (readonly PeriodId[])[] = [
  ["all"],
  ["this-week", "last-week", "30d"],
  ["this-month", "last-month"],
  ["this-quarter", "last-quarter"],
  ["this-year", "last-year"],
  ["3m", "6m", "12m"],
  ["custom"],
];

const day = (value: string | null): string => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) ? value : "");

/** `period`, `from` and `to` of the address. What makes no sense reads as `fallback`. */
export const readPeriod = (params: URLSearchParams, fallback: PeriodId = "all"): PeriodValue => {
  const asked = params.get("period") ?? "";
  const period: PeriodId = monthOfPeriod(asked) ? (asked as PeriodId) : (PERIOD_OPTIONS.find((option) => option.id === asked)?.id ?? fallback);
  return period === "custom" ? { period, from: day(params.get("from")), to: day(params.get("to")) } : periodOf(period);
};

export const periodPatch = ({ period, from, to }: PeriodValue, fallback: PeriodId = "all"): QueryPatch => ({
  period: period === fallback ? null : period,
  from: period === "custom" && from ? from : null,
  to: period === "custom" && to ? to : null,
});

/** The days of a period as of today; a null end is open. */
export const periodRange = ({ period, from, to }: PeriodValue, today: Date = new Date()): DateRange => computeRange(period, isoDay(today), from, to);
