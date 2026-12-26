import { format } from "date-fns";
import { openUserDb } from "@/lib/db";
import { createAccount, insertPlanned, insertTransactions } from "@/lib/dataset/store";
import { forgetUndo } from "@/lib/dataset/undo";
import { generateDemo } from "./generate";

/** Removes demo accounts with everything in them; the user's own data stays. */
export const removeDemo = (userId: string): void => {
  const db = openUserDb(userId);
  for (const table of ["accounts", "rules", "own_accounts", "memory_notes", "categories", "category_groups"]) {
    db.prepare(`DELETE FROM ${table} WHERE is_demo = 1`).run();
  }
  // An earlier undo could otherwise bring removed demo rows back, next to real ones.
  forgetUndo(userId);
};

/** Idempotent: replaces any earlier demo data. */
export const loadDemo = (userId: string, endDate = format(new Date(), "yyyy-MM-dd")): void => {
  const demo = generateDemo(endDate);
  removeDemo(userId);
  for (const account of demo.accounts) createAccount(userId, account);
  insertTransactions(userId, demo.transactions);
  insertPlanned(userId, demo.planned);
};
