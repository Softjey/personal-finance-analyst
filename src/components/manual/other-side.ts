"use client";

/** The other side of rows the person just called their own transfer. Browser safe. */
import { send, useChange } from "@/components/manual/client";
import { useFinance } from "@/lib/finance-context";
import { rateDate } from "@/lib/fx";
import { useI18n } from "@/lib/i18n-context";
import type { BankTransaction } from "@/types/bank";

const DAYS = 4;
// Banks and cards convert at their own rate.
const TOLERANCE = 0.15;

const day = (iso: string): number => Date.parse(iso) / 86_400_000;

/**
 * For each row, the closest opposite one in another account that is not a transfer yet: within a few
 * days and close enough in amount. Every row is used once.
 */
export const otherSides = (marked: readonly BankTransaction[], rows: readonly BankTransaction[], rateTo: (currency: string, date?: string) => number): string[] => {
  const taken = new Set(marked.map((row) => row.id));
  const open = rows.filter((row) => !row.isInternalTransfer && !row.isPlanned && !row.mirrorOf);
  const found: string[] = [];
  for (const row of marked) {
    const amount = Math.abs(row.amount) * rateTo(row.currency, rateDate(row));
    let best: { id: string; apart: number; days: number } | null = null;
    for (const other of open) {
      if (taken.has(other.id) || other.accountId === row.accountId || Math.sign(other.amount) === Math.sign(row.amount)) continue;
      const days = Math.abs(day(other.bookingDateISO) - day(row.bookingDateISO));
      if (days > DAYS) continue;
      const apart = Math.abs(Math.abs(other.amount) * rateTo(other.currency, rateDate(other)) - amount) / amount;
      if (apart > TOLERANCE) continue;
      if (!best || apart < best.apart || (apart === best.apart && days < best.days)) best = { id: other.id, apart, days };
    }
    if (best) {
      taken.add(best.id);
      found.push(best.id);
    }
  }
  return found;
};

/** What the notice offers after rows were marked as own transfers: mark their other sides too. */
export function useOtherSideOffer(): (ids: readonly string[]) => { label: string; run: () => void }[] {
  const { t } = useI18n();
  const f = useFinance();
  const { change } = useChange();
  return (ids) => {
    const marked = f.allTransactions.filter((row) => ids.includes(row.id) && !row.isInternalTransfer);
    const found = otherSides(marked, f.allTransactions, f.rateOn);
    if (found.length === 0) return [];
    const run = () =>
      void change(
        () => send("PATCH", "/api/transactions", { ids: found, internal: true }),
        (result) => t("edit.changed", { count: result.count ?? 0 })
      );
    return [{ label: t("tx.otherSide", { count: found.length }), run }];
  };
}
