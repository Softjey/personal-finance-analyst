/** "Add by hand" on the Operations page: an expense, income, or a transfer between own accounts. */
import { z } from "zod";
import { openUserDb, transaction } from "@/lib/db";
import { isSupportedCurrency, round2 } from "@/lib/currencies";
import { addTransaction, EditError, LIMITS, requireNoDemo } from "./edit";
import { category, id, pastDate } from "./schemas";
import { createAccount, insertTransactions } from "./store";

/** `accountId` of "Cash": the cash account in the chosen currency, created when there is none. */
export const CASH = "cash";

const text = z.string().trim().max(300);
/** Without a sign: the kind says which way the money went. */
const sum = z.number().min(0.01).max(1e12);
const currency = z.string().trim().toUpperCase().refine((code): boolean => isSupportedCurrency(code), "Unsupported currency");

const payment = z.object({
  kind: z.enum(["expense", "income"]),
  amount: sum,
  accountId: id,
  /** Needed for cash; for any other account it must be the account's own. */
  currency: currency.optional(),
  /** Name of the cash account when it has to be created. */
  cashName: z.string().trim().min(1).max(80).optional(),
  date: pastDate,
  merchant: text.optional(),
  /** What the row is called without a name, in the person's language ("Groceries", "Expense"). */
  label: z.string().trim().min(1).max(300).optional(),
  category: category.optional(),
  clearDemo: z.boolean().optional(),
});

const move = z.object({
  kind: z.literal("transfer"),
  /** What left the first account, in its currency. */
  amount: sum,
  /** What arrived, in the second account's currency; needed when the two differ. */
  toAmount: sum.optional(),
  fromAccountId: id,
  toAccountId: id,
  date: pastDate,
  clearDemo: z.boolean().optional(),
});

export const manualOperation = z.discriminatedUnion("kind", [payment, move]);
export type ManualOperationInput = z.infer<typeof manualOperation>;

interface Account {
  id: string;
  name: string;
  currency: string;
}

const accountById = (userId: string, accountId: string): Account => {
  const row = openUserDb(userId).prepare("SELECT id, name, currency FROM accounts WHERE id = ?").get(accountId) as Account | undefined;
  if (!row) throw new EditError("not_found");
  return row;
};

const cashAccount = (userId: string, code: string, name: string): string => {
  const db = openUserDb(userId);
  const found = db.prepare("SELECT id FROM accounts WHERE type = 'cash' AND currency = ? ORDER BY created_at LIMIT 1").get(code) as
    | { id: string }
    | undefined;
  if (found) return found.id;
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM accounts").get() as { n: number };
  if (Number(n) >= LIMITS.accounts) throw new EditError("limit");
  return createAccount(userId, { name, currency: code, type: "cash" });
};

const addPayment = (userId: string, input: z.infer<typeof payment>): string[] => {
  let accountId = input.accountId;
  if (accountId === CASH) {
    if (!input.currency) throw new EditError("invalid");
    accountId = cashAccount(userId, input.currency, input.cashName ?? "Cash");
  } else if (input.currency && input.currency !== accountById(userId, accountId).currency) {
    // An amount in another currency would be stored as if it were the account's.
    throw new EditError("invalid");
  }
  return [
    addTransaction(userId, {
      accountId,
      date: input.date,
      amount: input.kind === "expense" ? -input.amount : input.amount,
      description: input.merchant || input.label || (input.kind === "expense" ? "Expense" : "Income"),
      category: input.category,
    }),
  ];
};

const addTransfer = (userId: string, input: z.infer<typeof move>): string[] => {
  const from = accountById(userId, input.fromAccountId);
  const to = accountById(userId, input.toAccountId);
  if (from.id === to.id) throw new EditError("invalid");
  const same = from.currency === to.currency;
  // Nobody knows the bank's rate, so what arrived is never guessed.
  if (same ? input.toAmount !== undefined && round2(input.toAmount) !== round2(input.amount) : input.toAmount === undefined) {
    throw new EditError("invalid");
  }
  const db = openUserDb(userId);
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM transactions").get() as { n: number };
  if (Number(n) + 2 > LIMITS.transactions) throw new EditError("limit");
  const seq = (accountId: string): number =>
    Number(
      (db.prepare("SELECT COALESCE(MAX(seq), -1) + 1 AS seq FROM transactions WHERE account_id = ? AND date = ?").get(accountId, input.date) as {
        seq: number;
      }).seq
    );
  const row = (accountId: string, amount: number) => ({
    accountId,
    date: input.date,
    seq: seq(accountId),
    description: `${from.name} → ${to.name}`,
    amount,
    category: "Internal Transfer" as const,
    source: "manual" as const,
  });
  const ids = insertTransactions(userId, [row(from.id, -input.amount), row(to.id, input.toAmount ?? input.amount)]);
  // The person said it is their own transfer: no rule of theirs may make it spending.
  const keep = db.prepare("UPDATE transactions SET manual_category = 'Internal Transfer' WHERE id = ?");
  for (const each of ids) keep.run(each);
  return ids;
};

/** Returns the new row ids. All of it is saved or nothing, a new cash account included. */
export const addManualOperation = (userId: string, input: ManualOperationInput): string[] => {
  requireNoDemo(userId, input.clearDemo);
  return transaction(openUserDb(userId), () =>
    input.kind === "transfer" ? addTransfer(userId, input) : addPayment(userId, input)
  );
};
