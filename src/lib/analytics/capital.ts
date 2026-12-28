/**
 * Money on several accounts at past moments, restated in one currency. Each account is summed in its
 * own currency first and the balance is converted at the rate of the moment: adding up converted
 * movements would keep every one of them at its old rate.
 */
import { balanceSeries, shiftDays, type Bucket } from "@/lib/analytics/steps";
import type { Fx } from "@/lib/fx";
import type { AccountSummary, BankTransaction } from "@/types/bank";

const byAccount = (rows: readonly BankTransaction[]): Map<string, BankTransaction[]> => {
  const map = new Map<string, BankTransaction[]>();
  for (const row of rows) {
    const list = map.get(row.accountId);
    if (list) list.push(row);
    else map.set(row.accountId, [row]);
  }
  return map;
};

/**
 * The balance at the end of each bucket and the one before the first. `rows` are in their accounts'
 * own currencies.
 */
export const capitalSeries = (
  accounts: readonly AccountSummary[],
  rows: readonly BankTransaction[],
  buckets: Bucket[],
  currency: string,
  fx: Fx
): { opening: number; closing: number[] } => {
  const own = byAccount(rows);
  const before = buckets.length ? shiftDays(buckets[0].from, -1) : undefined;
  let opening = 0;
  const closing = buckets.map(() => 0);
  for (const account of accounts) {
    const series = balanceSeries(account.startBalance, own.get(account.id) ?? [], buckets);
    opening += fx.convert(series.opening, account.currency, currency, before);
    series.closing.forEach((balance, index) => {
      closing[index] += fx.convert(balance, account.currency, currency, buckets[index].to);
    });
  }
  return { opening, closing };
};

/**
 * The balance at the end of `day`, at that day's rate. `counted` says which rows are in it; without a
 * day, today's rate is used.
 */
export const capitalAt = (
  accounts: readonly AccountSummary[],
  rows: readonly BankTransaction[],
  counted: (row: BankTransaction) => boolean,
  day: string | undefined,
  currency: string,
  fx: Fx
): number => {
  const own = byAccount(rows);
  return accounts.reduce((total, account) => {
    const balance = (own.get(account.id) ?? []).reduce((sum, row) => (counted(row) ? sum + row.amount : sum), account.startBalance);
    return total + fx.convert(balance, account.currency, currency, day);
  }, 0);
};
