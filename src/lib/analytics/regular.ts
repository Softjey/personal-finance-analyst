/** The "Regular payments" page: what is paid every month, what changed, and what is coming. */
import { joinSplits } from "@/lib/personal/split";
import { addDays, parseISO } from "date-fns";
import { normalizeText } from "@/lib/categorize";
import { rowGroup } from "@/lib/categories";
import { round2 } from "@/lib/currencies";
import type { BankTransaction } from "@/types/bank";
import { daysBetween, isoDay } from "./dashboard";
import { findRecurring } from "./recurring";
import { median, sum } from "./stats";
import { merchantOf } from "./summary";

export const SECTIONS = ["subscriptions", "home", "taxes", "other"] as const;
export type Section = (typeof SECTIONS)[number];

const PRICE_CHANGE = 0.05;
/** Days ahead that "coming up" looks. */
const AHEAD = 30;
/** A planned payment this close to an expected one of the same payee is the same payment. */
const SAME_PAYMENT_DAYS = 7;
/** Payments of an account silent this long are listed, but nothing is promised about the coming days. */
const FORECAST_STALE_DAYS = 62;

const DAYS = { weekly: 7, biweekly: 14, monthly: 30, quarterly: 91, yearly: 365 } as const;
const PER_YEAR = { weekly: 365.25 / 7, biweekly: 365.25 / 14, monthly: 12, quarterly: 4, yearly: 1 } as const;

export interface RegularPayment {
  /** What "not a regular payment" remembers. */
  key: string;
  merchant: string;
  category: string;
  section: Section;
  cadence: keyof typeof DAYS;
  amount: number;
  perYear: number;
  last: string;
  /** Null when it looks cancelled. */
  next: string | null;
  priceChange: { from: number; to: number; since: string } | null;
}

export interface Coming {
  date: string;
  merchant: string;
  amount: number;
  planned: boolean;
}

/** Long overdue dates are moved forward; those a few days late are still expected. */
const upcoming = (date: string, days: number, today: string): string => {
  let next = date;
  while (daysBetween(next, today) - 1 > SAME_PAYMENT_DAYS) next = isoDay(addDays(parseISO(next), days));
  return next;
};

export const sectionOf = (row: Pick<BankTransaction, "category" | "categoryGroup">): Section => {
  const group = rowGroup(row);
  if (row.category === "Subscriptions & Apps" || row.category === "Sports & Fitness" || group === "Software & Online" || group === "Leisure") return "subscriptions";
  if (group === "Housing" || group === "Bills & Utilities") return "home";
  if (group === "Taxes & Admin") return "taxes";
  return "other";
};

/**
 * @param rows counted rows of all time in one currency, with the person's filters; no planned rows
 * @param planned rows the person planned, in the same currency
 * @param hidden keys the person said are not regular payments
 */
export const regularPayments = (rows: BankTransaction[], planned: BankTransaction[], hidden: string[], today: string) => {
  const real = joinSplits(rows).filter((row) => !row.isPlanned && !row.isInternalTransfer && row.bookingDateISO <= today);
  // Each account's data ends on its own day; a payment is not late on an account without a newer statement.
  const ends = new Map<string, string>();
  for (const row of real) if (row.bookingDateISO > (ends.get(row.accountId) ?? "")) ends.set(row.accountId, row.bookingDateISO);

  const groups = new Map<string, BankTransaction[]>();
  for (const row of real) {
    if (row.amount >= 0) continue;
    const key = normalizeText(merchantOf(row));
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  const until = [...ends.values()].sort().at(-1) ?? "";

  const all = findRecurring({ analyzed: real, coverage: { from: "", to: until } }).map((item) => {
    const group = (groups.get(item.key) ?? []).sort((a, b) => a.bookingDateISO.localeCompare(b.bookingDateISO));
    // One payee with several subscriptions was split by amount: each keeps its own rows and key.
    const split = item.count !== group.length;
    const own = split ? group.filter((row) => Math.abs(round2(-row.amount) - item.amount) < 0.005) : group;
    const lastRow = own.at(-1) ?? group.at(-1)!;
    const days = DAYS[item.cadence];
    const active = daysBetween(item.last, ends.get(lastRow.accountId) ?? until) - 1 <= days * 1.5;

    const amounts = own.map((row) => -row.amount);
    const window = Math.min(3, Math.floor(amounts.length / 2));
    let priceChange: RegularPayment["priceChange"] = null;
    const section = sectionOf(lastRow);
    // A shop visited every month has no price; only things billed have one.
    if (!split && window >= 2 && section !== "other") {
      const from = median(amounts.slice(0, window));
      const to = median(amounts.slice(-window));
      // A price is a step between two steady amounts; a bill that swings every month has no price.
      const steady = (values: number[], around: number) => values.every((value) => Math.abs(value - around) <= around * PRICE_CHANGE);
      if (Math.abs(to - from) > from * PRICE_CHANGE && steady(amounts.slice(0, window), from) && steady(amounts.slice(-window), to)) {
        const since = own.find((row, index) => index >= window && Math.abs(-row.amount - to) <= to * PRICE_CHANGE);
        priceChange = { from: round2(from), to: round2(to), since: (since ?? lastRow).bookingDateISO };
      }
    }
    return {
      key: split ? `${item.key}|${item.amount.toFixed(2)}` : item.key,
      merchant: item.merchant,
      category: item.category,
      section,
      cadence: item.cadence,
      amount: item.amount,
      // From the amount, not the rounded monthly share: a yearly 1 225 is 1 225 a year.
      perYear: round2(item.amount * PER_YEAR[item.cadence]),
      last: item.last,
      next: active ? upcoming(item.next, days, today) : null,
      fresh: daysBetween(ends.get(lastRow.accountId) ?? until, today) - 1 <= FORECAST_STALE_DAYS,
      priceChange,
    } satisfies RegularPayment & { fresh: boolean };
  });

  const gone = new Set(hidden);
  const shown = all.filter((item) => !gone.has(item.key));
  const active = shown.filter((item) => item.next !== null);
  const horizon = isoDay(addDays(parseISO(today), AHEAD));

  const coming: Coming[] = planned
    .filter((row) => row.amount < 0 && row.bookingDateISO >= today && row.bookingDateISO <= horizon)
    .map((row) => ({ date: row.bookingDateISO, merchant: merchantOf(row), amount: round2(-row.amount), planned: true }));
  const plannedOnes = [...coming];
  for (const item of active) {
    if (!item.fresh) continue;
    const days = DAYS[item.cadence];
    for (let date = item.next!; date <= horizon; date = isoDay(addDays(parseISO(date), days))) {
      const due = date < today ? today : date;
      const known = plannedOnes.some(
        (other) => normalizeText(other.merchant) === normalizeText(item.merchant) && Math.abs(daysBetween(other.date, due) - 1) <= SAME_PAYMENT_DAYS
      );
      if (!known) coming.push({ date: due, merchant: item.merchant, amount: item.amount, planned: false });
    }
  }
  coming.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);

  const perYear = sum(active.map((item) => item.perYear));
  return {
    active: active.sort((a, b) => b.perYear - a.perYear),
    stopped: shown.filter((item) => item.next === null).sort((a, b) => b.last.localeCompare(a.last)),
    hidden: all.filter((item) => gone.has(item.key)),
    perMonth: round2(perYear / 12),
    perYear: round2(perYear),
    coming,
    comingTotal: round2(sum(coming.map((item) => item.amount))),
    /** The newest day with data, to warn when it is old. */
    until,
  };
};
