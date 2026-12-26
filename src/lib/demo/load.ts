import { format } from "date-fns";
import { openUserDb } from "@/lib/db";
import { createAccount, insertPlanned, insertTransactions } from "@/lib/dataset/store";
import { addMemory, createOwnAccounts, createRules } from "@/lib/personal/store";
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
  // Examples of the personal model, worded like the person's own.
  createRules(
    userId,
    [
      { conditions: { text: ["maple street apartment"], direction: "out", amountMin: 500, amountMax: 1500 }, actions: { category: "Housing", merchant: "Rent" } },
      { conditions: { text: ["fitness club"] }, actions: { category: "Sports & Fitness" } },
    ],
    { createdBy: "demo" }
  );
  createOwnAccounts(userId, [{ name: "Savings at another bank (demo)", digits: "55550000" }], { demo: true });
  addMemory(userId, ["Alex borrows money and pays it back: it is a debt, not spending."], "demo");
};
