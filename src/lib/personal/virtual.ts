/**
 * Virtual accounts (cash, investment, debt, deposit) have no statements: their history is what the
 * other accounts say. A rule's "transfer to account X" adds the other side of the row there, so the
 * balance follows. The extra rows are computed on read and never stored.
 */
import { round2 } from "@/lib/currencies";
import type { Fx } from "@/lib/fx";
import type { AccountType } from "@/types/bank";

export interface Target {
  id: string;
  type: AccountType;
  currency: string;
}

export interface SourceRow {
  id: string;
  accountId: string;
  currency: string;
  date: string;
  amount: number;
  transferAccountId?: string;
  /** Already linked to the other side of a transfer. */
  linked: boolean;
}

export interface Mirror {
  /** Id of the row it mirrors. */
  of: string;
  accountId: string;
  date: string;
  amount: number;
}

const WINDOW_DAYS = 3;
const day = (date: string): number => Date.parse(date) / 86_400_000;

/**
 * The missing other sides. Nothing is added for a bank account (its statement has the row), for a
 * row already linked, or when the target already holds the opposite amount within a few days (the
 * person recorded both sides).
 */
export const mirrorRows = (
  sources: readonly SourceRow[],
  targets: ReadonlyMap<string, Target>,
  stored: readonly { accountId: string; date: string; amount: number }[],
  fx: Fx
): Mirror[] => {
  const taken = new Map<string, number[]>();
  const key = (accountId: string, amount: number) => `${accountId}|${Math.round(amount * 100)}`;
  for (const row of stored) {
    if (targets.get(row.accountId)?.type === "bank") continue;
    const list = taken.get(key(row.accountId, row.amount));
    if (list) list.push(day(row.date));
    else taken.set(key(row.accountId, row.amount), [day(row.date)]);
  }
  const mirrors: Mirror[] = [];
  for (const row of sources) {
    const target = row.transferAccountId ? targets.get(row.transferAccountId) : undefined;
    if (!target || target.type === "bank" || target.id === row.accountId || row.linked) continue;
    const amount = round2(fx.convert(-row.amount, row.currency, target.currency, row.date));
    const same = taken.get(key(target.id, amount));
    const at = day(row.date);
    const index = same?.findIndex((other) => Math.abs(other - at) <= WINDOW_DAYS) ?? -1;
    if (index >= 0) {
      same!.splice(index, 1);
      continue;
    }
    mirrors.push({ of: row.id, accountId: target.id, date: row.date, amount });
  }
  return mirrors;
};
