/**
 * Split payments. Computed on read: the dataset shows one row per part, so every total is right
 * without knowing about splits. Browser safe.
 */
import type { SplitPart } from "./types";

const cents = (value: number): number => Math.round(value * 100);

/**
 * The signed amounts of the parts of a payment, in the order of the parts. Null when the split does
 * not fit it: fixed amounts do not add up to it, or a part would be nothing.
 */
export const splitAmounts = (total: number, parts: readonly SplitPart[]): number[] | null => {
  const whole = Math.abs(cents(total));
  let left = whole;
  const shares = parts.map((part, at) => {
    if (part.rest) return 0;
    // The last percent takes what rounding left over.
    const share = part.percent === undefined ? cents(part.amount!) : at === parts.length - 1 ? left : Math.round((whole * part.percent) / 100);
    left -= share;
    return share;
  });
  const rest = parts.findIndex((part) => part.rest);
  if (rest >= 0) shares[rest] = left;
  else if (left !== 0) return null;
  if (shares.some((share) => share <= 0)) return null;
  const sign = total < 0 ? -1 : 1;
  return shares.map((share) => (sign * share) / 100);
};

/** The id of the row showing part `at` (from 0): the first one keeps the payment's own id. */
export const partId = (id: string, at: number): string => (at === 0 ? id : `${id}#${at + 1}`);

/** The stored transaction behind a row id. */
export const storedId = (id: string): string => id.replace(/#\d+$/, "");

/**
 * One row per payment again, for what is about payments and not money per category (what repeats,
 * what was charged twice). Parts that went to a debt stay apart: they are not spending.
 */
export const joinSplits = <T extends { amount: number; amountPivot: number; isInternalTransfer: boolean; split?: { of: string } }>(
  rows: readonly T[]
): T[] => {
  const joined: T[] = [];
  const at = new Map<string, number>();
  for (const row of rows) {
    if (!row.split) {
      joined.push(row);
      continue;
    }
    const key = `${row.split.of}|${row.isInternalTransfer}`;
    const found = at.get(key);
    if (found === undefined) {
      at.set(key, joined.length);
      joined.push(row);
    } else {
      const first = joined[found];
      joined[found] = { ...first, amount: (cents(first.amount) + cents(row.amount)) / 100, amountPivot: first.amountPivot + row.amountPivot };
    }
  }
  return joined;
};
