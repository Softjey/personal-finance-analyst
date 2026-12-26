/** Income and spending of the listed rows, as every figure counts them: the Overview and the Transactions page agree. */
import type { BankTransaction } from "@/types/bank";

/**
 * @param counted the period's rows after refunds, taxes and exclusions are applied
 * @param listed the bank's rows on screen: all of the period, or those a search narrowed to
 */
export const periodSums = (counted: readonly BankTransaction[], listed: readonly BankTransaction[]) => {
  const shown = new Set(listed.map((row) => row.id));
  const inSums = new Set<string>();
  let income = 0;
  let expense = 0;
  for (const row of counted) {
    if (!shown.has(row.id)) continue;
    inSums.add(row.id);
    if (row.amount > 0) income += row.amount;
    else expense += row.amount;
  }
  const internal = listed.reduce((sum, row) => (row.isInternalTransfer && !inSums.has(row.id) ? sum + Math.abs(row.amount) : sum), 0);
  return { income, expense, internal };
};
