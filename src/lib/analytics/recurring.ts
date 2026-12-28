/** Payments that repeat (subscriptions, rent, fees) and large ones that do not. */
import { joinSplits } from "@/lib/personal/split";
import { addDays, parseISO } from "date-fns";
import { normalizeText } from "@/lib/categorize";
import { round2 } from "@/lib/currencies";
import type { BankTransaction } from "@/types/bank";
import { daysBetween, isoDay } from "./dashboard";
import { median, sum } from "./stats";
import { clip, merchantOf, ofDirection } from "./summary";
import type { View } from "./view";

const CADENCES = [
  { id: "weekly", days: 7, min: 5, max: 9, occurrences: 4, perMonth: 365.25 / 12 / 7 },
  { id: "biweekly", days: 14, min: 12, max: 16, occurrences: 3, perMonth: 365.25 / 12 / 14 },
  { id: "monthly", days: 30, min: 26, max: 35, occurrences: 3, perMonth: 1 },
  { id: "quarterly", days: 91, min: 80, max: 100, occurrences: 3, perMonth: 1 / 3 },
  { id: "yearly", days: 365, min: 350, max: 380, occurrences: 2, perMonth: 1 / 12 },
] as const;

const keyOf = (row: BankTransaction): string => normalizeText(merchantOf(row));

export const findRecurring = (view: Pick<View, "analyzed" | "coverage">) => {
  const groups = new Map<string, BankTransaction[]>();
  for (const row of ofDirection(joinSplits(view.analyzed), "expense")) {
    const list = groups.get(keyOf(row));
    if (list) list.push(row);
    else groups.set(keyOf(row), [row]);
  }

  const end = view.coverage?.to ?? "";
  const describe = (key: string, rows: BankTransaction[]) => {
    const sorted = [...rows].sort((x, y) => x.bookingDateISO.localeCompare(y.bookingDateISO));
    const gaps = sorted.slice(1).map((row, index) => daysBetween(sorted[index].bookingDateISO, row.bookingDateISO) - 1);
    if (!gaps.length) return null;
    const typicalGap = median(gaps);
    const cadence = CADENCES.find((item) => typicalGap >= item.min && typicalGap <= item.max);
    if (!cadence || sorted.length < cadence.occurrences) return null;
    const regular = gaps.filter((gap) => gap >= cadence.min && gap <= cadence.max).length / gaps.length;
    const amounts = sorted.map((row) => Math.abs(row.amount));
    const typical = median(amounts);
    const near = (amount: number, around: number) => Math.abs(amount - around) <= around * 0.35;
    const steady = amounts.filter((amount) => near(amount, typical)).length / amounts.length;
    // A price that stepped up and stayed is far from the median but still close to the payment before it.
    const stepped = amounts.slice(1).filter((amount, index) => near(amount, amounts[index])).length / (amounts.length - 1);
    if (regular < 0.7 || (steady < 0.7 && stepped < 0.9)) return null;
    const last = sorted.at(-1)!;
    // The latest payments, so a changed price or rent shows as it is now.
    const current = median(amounts.slice(-3));
    return {
      key,
      merchant: clip(merchantOf(last)),
      category: last.category,
      cadence: cadence.id,
      amount: round2(current),
      perMonth: round2(current * cadence.perMonth),
      count: sorted.length,
      first: sorted[0].bookingDateISO,
      last: last.bookingDateISO,
      next: isoDay(addDays(parseISO(last.bookingDateISO), cadence.days)),
      // Stopped when the next one was due well before the data ends.
      active: !end || daysBetween(last.bookingDateISO, end) - 1 <= cadence.days * 1.5,
    };
  };

  const found = [];
  for (const [key, rows] of groups) {
    const whole = describe(key, rows);
    if (whole) {
      found.push(whole);
      continue;
    }
    // One merchant may bill several subscriptions (app stores): look at each amount on its own.
    const byAmount = new Map<string, BankTransaction[]>();
    for (const row of rows) {
      const amount = row.amount.toFixed(2);
      const list = byAmount.get(amount);
      if (list) list.push(row);
      else byAmount.set(amount, [row]);
    }
    const parts = [...byAmount.values()].flatMap((same) => describe(key, same) ?? []);
    // Two equal amounts a year apart happen by chance at any shop used often; a yearly bill is not one of many.
    const explained = sum(parts.map((item) => item.count)) >= rows.length / 2;
    found.push(...parts.filter((item) => item.cadence !== "yearly" || explained));
  }
  return found.sort((a, b) => b.perMonth - a.perMonth);
};

export const recurringReport = (view: View, limit: number) => {
  const recurring = findRecurring(view);
  const keys = new Set(recurring.map((item) => item.key));
  const payments = ofDirection(view.analyzed, "expense");
  const amounts = payments.map((row) => Math.abs(row.amount)).sort((a, b) => a - b);
  // "Large": in the top tenth and at least three typical payments.
  const threshold = Math.max(amounts[Math.floor(amounts.length * 0.9)] ?? 0, 3 * median(amounts));
  const visits = new Map<string, number>();
  for (const row of payments) visits.set(keyOf(row), (visits.get(keyOf(row)) ?? 0) + 1);
  // A big shopping trip to a usual place is not an irregular cost.
  const irregular = payments
    .filter((row) => !keys.has(keyOf(row)) && visits.get(keyOf(row))! <= 3 && Math.abs(row.amount) >= threshold)
    .sort((a, b) => a.amount - b.amount);
  const irregularTotal = sum(irregular.map((row) => Math.abs(row.amount)));
  const averaged = new Set(view.averaged);
  const active = recurring.filter((item) => item.active);

  return {
    recurringPerMonth: round2(sum(active.map((item) => item.perMonth))),
    recurringCount: recurring.length,
    recurring: recurring.slice(0, limit).map((item) => ({ ...item, key: undefined })),
    irregular: {
      largeFrom: round2(threshold),
      count: irregular.length,
      total: round2(irregularTotal),
      perMonth: round2(sum(irregular.filter((row) => averaged.has(row)).map((row) => Math.abs(row.amount))) / view.averageMonths),
      shareOfSpending: round2(irregularTotal / (view.expense || 1)),
      largest: irregular.slice(0, limit).map((row) => ({
        date: row.bookingDateISO,
        amount: round2(Math.abs(row.amount)),
        merchant: clip(merchantOf(row)),
        category: row.category,
      })),
    },
  };
};
