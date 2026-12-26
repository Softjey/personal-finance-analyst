/** What the person's stored rows already say about a payee, so it arrives sorted the next time. */
import { normalizeText } from "@/lib/categorize";
import { cleanMerchant } from "@/lib/merchant";
import type { TransactionCategory } from "@/types/bank";
import type { StoredRow } from "./stored";

/** Categories that mean nobody knew. */
const UNSORTED: ReadonlySet<string> = new Set(["Other Expense", "Other Income", "Online Payments", "Internal Transfer"]);

/** One payee whatever the bank's wording: no operation words, dates, references or other numbers. */
export const payeeKey = (merchant: string, amount: number): string =>
  `${normalizeText(cleanMerchant(merchant)).replace(/\d+/g, "").replace(/\s+/g, " ").trim()}|${amount < 0 ? "-" : "+"}`;

/**
 * The category of each known payee: the newest choice made by hand, else the one most of its rows have.
 * `rows` come oldest first.
 */
export const learnedCategories = (rows: readonly StoredRow[]): Map<string, TransactionCategory> => {
  const chosen = new Map<string, TransactionCategory>();
  const counts = new Map<string, Map<TransactionCategory, number>>();
  for (const row of rows) {
    const key = payeeKey(row.merchant || row.description, row.amount);
    if (row.manualCategory) {
      if (row.manualCategory !== "Internal Transfer") chosen.set(key, row.manualCategory);
    } else if (!row.isInternal && !UNSORTED.has(row.category)) {
      let own = counts.get(key);
      if (!own) counts.set(key, (own = new Map()));
      own.set(row.category, (own.get(row.category) ?? 0) + 1);
    }
  }
  for (const [key, own] of counts) {
    if (!chosen.has(key)) chosen.set(key, [...own].sort((a, b) => b[1] - a[1])[0][0]);
  }
  return chosen;
};
