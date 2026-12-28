/**
 * The "Recurring" tab: payments the app noticed by itself because they repeat. They are guesses, so
 * the amounts are approximate, there is no price-change notice and no way to correct them by hand.
 */
import { regularPayments } from "@/lib/analytics/regular";
import { merchantOf } from "@/lib/analytics/summary";
import { normalizeText } from "@/lib/categorize";
import { round2 } from "@/lib/currencies";
import { joinSplits } from "@/lib/personal/split";
import type { BankTransaction } from "@/types/bank";

export type Cadence = ReturnType<typeof regularPayments>["active"][number]["cadence"];

export interface Guess {
  /** Identifies the guess in the address. */
  key: string;
  merchant: string;
  category: string;
  cadence: Cadence;
  amount: number;
  perYear: number;
  first: string;
  last: string;
  /** Roughly when the next one is due; null when it looks stopped. */
  next: string | null;
  /** Account of the latest payment. */
  accountId: string;
  /** Newest first; each one opens its operation. */
  payments: BankTransaction[];
}

export interface Guesses {
  perMonth: number;
  active: Guess[];
  stopped: Guess[];
}

/**
 * @param rows rows of all time in the base currency, with own-transfer marks; the page's filters and
 * period do not apply here
 * @param hidden keys the person once said are not regular payments: those stay hidden
 */
export const recurringGuesses = (rows: readonly BankTransaction[], hidden: string[], today: string): Guesses => {
  const real = joinSplits(rows).filter((row) => !row.isInternalTransfer && !row.excluded && row.bookingDateISO <= today);
  const report = regularPayments(real, hidden, today);

  const groups = new Map<string, BankTransaction[]>();
  for (const row of real) {
    if (row.amount >= 0) continue;
    const key = normalizeText(merchantOf(row));
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  /** A payee with several subscriptions is keyed "payee|amount". */
  const paymentsOf = (key: string): BankTransaction[] => {
    const whole = groups.get(key);
    if (whole) return whole;
    const at = key.lastIndexOf("|");
    const amount = Number(key.slice(at + 1));
    return (groups.get(key.slice(0, at)) ?? []).filter((row) => Math.abs(round2(-row.amount) - amount) < 0.005);
  };

  const guess = (item: (typeof report.active)[number]): Guess[] => {
    const payments = [...paymentsOf(item.key)].sort((a, b) => b.bookingDateISO.localeCompare(a.bookingDateISO) || b.order - a.order);
    const [latest] = payments;
    const oldest = payments.at(-1);
    if (!latest || !oldest) return [];
    const { key, merchant, category, cadence, amount, perYear, last, next } = item;
    return [{ key, merchant, category, cadence, amount, perYear, first: oldest.bookingDateISO, last, next, accountId: latest.accountId, payments }];
  };

  return { perMonth: report.perMonth, active: report.active.flatMap(guess), stopped: report.stopped.flatMap(guess) };
};
