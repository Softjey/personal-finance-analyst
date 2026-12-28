/** A transfer between own accounts is two bank rows but one operation: "Business → Main". */
import { daysBetween } from "@/lib/analytics/dashboard";
import { rateDate } from "@/lib/fx";
import type { BankTransaction } from "@/types/bank";

export type Entry =
  | { type: "single"; id: string; row: BankTransaction }
  | { type: "transfer"; id: string; out: BankTransaction; in: BankTransaction };

const DAYS = 4;
// Banks and cards convert at their own rate, which differs from the published one of the day.
const TOLERANCE = 0.15;

/**
 * Pairs each outgoing own-transfer row with the incoming one in another account that is closest in
 * amount and date; a computed other side always pairs with the row it mirrors. Rows without a partner
 * stay single. The entry's id is the outgoing row's.
 */
export const pairTransfers = (rows: readonly BankTransaction[], rateOn: (currency: string, date?: string) => number): Entry[] => {
  const internal = rows.filter((row) => row.isInternalTransfer);
  const incoming = internal.filter((row) => row.amount > 0);
  const byId = new Map(internal.map((row) => [row.id, row]));
  const partner = new Map<string, BankTransaction>();
  const taken = new Set<string>();
  const pair = (out: BankTransaction, into: BankTransaction) => {
    partner.set(out.id, into);
    taken.add(out.id);
    taken.add(into.id);
  };

  for (const mirror of internal) {
    const source = mirror.mirrorOf ? byId.get(mirror.mirrorOf) : undefined;
    if (!source || taken.has(source.id) || Math.sign(source.amount) === Math.sign(mirror.amount)) continue;
    if (source.amount < 0) pair(source, mirror);
    else pair(mirror, source);
  }

  // The closest pairs first, so an early row does not take another's exact partner.
  const candidates: { out: BankTransaction; into: BankTransaction; apart: number; days: number }[] = [];
  for (const out of internal) {
    if (out.amount >= 0 || taken.has(out.id)) continue;
    const amount = Math.abs(out.amount) * rateOn(out.currency, rateDate(out));
    for (const into of incoming) {
      if (taken.has(into.id) || into.accountId === out.accountId) continue;
      const days = Math.abs(daysBetween(out.bookingDateISO, into.bookingDateISO) - 1);
      if (days > DAYS) continue;
      const apart = Math.abs(into.amount * rateOn(into.currency, rateDate(into)) - amount) / amount;
      if (apart <= TOLERANCE) candidates.push({ out, into, apart, days });
    }
  }
  candidates.sort((a, b) => a.apart - b.apart || a.days - b.days);
  for (const { out, into } of candidates) if (!taken.has(out.id) && !taken.has(into.id)) pair(out, into);

  const second = new Set([...partner.values()].map((row) => row.id));
  return rows.flatMap((row): Entry[] => {
    if (second.has(row.id)) return [];
    const into = partner.get(row.id);
    return [into ? { type: "transfer", id: row.id, out: row, in: into } : { type: "single", id: row.id, row }];
  });
};
