/**
 * Manual changes to one user's data. Inputs are already validated (see `schemas.ts`); every change
 * returns a {@link Snapshot} of what it replaced, which the API turns into an undo token.
 *
 * Balances stay derived, so no change here has to recompute them. Refund links are kept as they are:
 * the dashboard ignores a link whose purchase is missing, which also lets an undo restore it.
 */
import { format } from "date-fns";
import { openUserDb, transaction, type Database } from "@/lib/db";
import { categorize } from "@/lib/categorize";
import { round2 } from "@/lib/currencies";
import { merchantName } from "@/lib/merchant";
import { shopText } from "@/lib/dataset/shop-text";
import { removeDemo } from "@/lib/demo/load";
import type { TransactionCategory } from "@/types/bank";
import { applyRules } from "@/lib/personal/apply";
import { fold } from "@/lib/personal/match";
import { storedId } from "@/lib/personal/split";
import { fromStored, loadResolver, type StoredRowColumns } from "@/lib/personal/resolver";
import { createRules, deleteRules, listRules, loadCatalog } from "@/lib/personal/store";
import { createAccount, insertPlanned, insertTransactions, type RowIdentity } from "./store";
import type { AccountPatch, MoneyBackInput, NewAccountInput, NewTransactionInput, PlannedInput, TransactionPatch } from "./schemas";
import type { Row, Snapshot } from "./undo";

/** Ceilings for what can be added by hand, far above real use; they only stop a script filling the disk. */
export const LIMITS = { accounts: 100, transactions: 100_000, planned: 1000, rules: 500 };

export type EditErrorCode = "not_found" | "demo_data" | "limit" | "invalid";

export class EditError extends Error {
  constructor(readonly code: EditErrorCode) {
    super(code);
  }
}

const count = (db: Database, table: "accounts" | "transactions" | "planned_transactions" | "rules"): number =>
  Number((db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n);

const rowById = (db: Database, table: string, id: string): Row => {
  // A part of a split payment stands for the payment.
  const key = table === "transactions" ? storedId(id) : id;
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(key) as Row | undefined;
  if (!row) throw new EditError("not_found");
  return { ...row };
};

/** The rows that exist, in the order asked for. Throws when none do. */
const rowsByIds = (db: Database, ids: readonly string[]): Row[] => {
  const statement = db.prepare("SELECT * FROM transactions WHERE id = ?");
  const rows = [...new Set(ids.map(storedId))].flatMap((id) => {
    const row = statement.get(id) as Row | undefined;
    return row ? [{ ...row }] : [];
  });
  if (rows.length === 0) throw new EditError("not_found");
  return rows;
};

const update = (db: Database, table: string, id: string, values: Row): void => {
  const columns = Object.keys(values);
  if (columns.length === 0) return;
  db.prepare(`UPDATE ${table} SET ${columns.map((column) => `${column} = ?`).join(", ")} WHERE id = ?`).run(
    ...columns.map((column) => values[column]),
    id
  );
};

/** The category and transfer flag the dashboard shows for a stored row. */
export const effectiveState = (userId: string) => {
  const resolver = loadResolver(userId);
  const accounts = new Map(
    (openUserDb(userId).prepare("SELECT id, currency, kind FROM accounts").all() as { id: string; currency: string; kind: string }[]).map((row) => [
      row.id,
      row,
    ])
  );
  return (row: Row): { category: TransactionCategory; internal: boolean } => {
    const stored = row as unknown as StoredRowColumns;
    const { category, isInternal } = resolver.resolve(fromStored(stored, accounts.get(stored.account_id)));
    return { category, internal: isInternal };
  };
};

/**
 * Real entries never go next to demo data: that would mix made-up money into the user's totals and
 * lose the entry when the demo is removed. Refuses, or removes the demo first when asked to.
 */
export const requireNoDemo = (userId: string, clearDemo = false): void => {
  if (!openUserDb(userId).prepare("SELECT 1 FROM accounts WHERE is_demo = 1").get()) return;
  if (!clearDemo) throw new EditError("demo_data");
  removeDemo(userId);
};

const nextSeq = (db: Database, accountId: string, date: string): number =>
  Number(
    (db.prepare("SELECT COALESCE(MAX(seq), -1) + 1 AS seq FROM transactions WHERE account_id = ? AND date = ?").get(
      accountId,
      date
    ) as { seq: number }).seq
  );

/** Category ids come from requests and agents: only ones the person has may be stored. */
const assertCategory = (userId: string, category: string | null | undefined): void => {
  if (!category) return;
  const info = loadCatalog(userId).get(category);
  if (!info || info.removed) throw new EditError("not_found");
};

/* ---------- Transactions ---------- */

export const addTransaction = (userId: string, input: NewTransactionInput): string => {
  requireNoDemo(userId, input.clearDemo);
  assertCategory(userId, input.category);
  const db = openUserDb(userId);
  rowById(db, "accounts", input.accountId);
  if (count(db, "transactions") >= LIMITS.transactions) throw new EditError("limit");
  const [id] = insertTransactions(userId, [
    {
      accountId: input.accountId,
      date: input.date,
      seq: nextSeq(db, input.accountId, input.date),
      description: input.description,
      amount: input.amount,
      category: input.category ?? categorize({ description: input.description, amount: input.amount }),
      source: "manual",
    },
  ]);
  // A category the person picked must win over their rules.
  if (input.category) update(db, "transactions", id, { manual_category: input.category });
  return id;
};

/**
 * Says what money that came in was paid back for, so it lowers that spending and is not income; null
 * takes that back. Only the part given by `amount` when it is not all of it.
 */
export const setMoneyBack = (userId: string, id: string, back: MoneyBackInput | null): Snapshot => {
  const db = openUserDb(userId);
  const before = rowById(db, "transactions", id);
  id = before.id as string;
  if (back) {
    const amount = before.amount as number;
    if (amount <= 0 || effectiveState(userId)(before).internal) throw new EditError("invalid");
    if ("refundOf" in back) {
      const purchase = rowById(db, "transactions", back.refundOf);
      back = { ...back, refundOf: purchase.id as string };
      if ((purchase.amount as number) >= 0 || (purchase.date as string) > (before.date as string)) throw new EditError("invalid");
    } else assertCategory(userId, back.category);
  }
  update(db, "transactions", id, {
    refund_of: back && "refundOf" in back ? back.refundOf : null,
    money_back_category: back && "category" in back ? back.category : null,
    money_back: back?.amount !== undefined && back.amount < (before.amount as number) ? round2(back.amount) : null,
  });
  return { transactions: [before] };
};

/** Marks or unmarks rows as money moved between own accounts. */
export const setInternal = (userId: string, ids: readonly string[], internal: boolean): Snapshot => {
  const db = openUserDb(userId);
  const before = rowsByIds(db, ids);
  const state = effectiveState(userId);
  transaction(db, () => {
    for (const row of before) {
      const id = row.id as string;
      if (internal) {
        update(db, "transactions", id, { manual_category: "Internal Transfer", not_transfer: 0 });
        continue;
      }
      const guess = categorize({
        description: row.description as string,
        merchant: row.merchant as string,
        amount: row.amount as number,
      });
      const next: Row = {
        is_internal: 0,
        not_transfer: 1,
        category: row.category === "Internal Transfer" ? guess : row.category,
        manual_category: row.manual_category === "Internal Transfer" ? null : row.manual_category,
      };
      // A rule may still call it a transfer; only a manual category outranks it.
      if (state({ ...row, ...next }).internal) next.manual_category = next.category;
      update(db, "transactions", id, next);
    }
  });
  return { transactions: before };
};

/**
 * Sets the category of rows. With `rememberMerchant` it also saves a rule per merchant, which covers
 * past and future rows; the chosen rows then follow the rule instead of a manual edit.
 */
export const setCategory = (
  userId: string,
  ids: readonly string[],
  category: TransactionCategory,
  rememberMerchant = false
): Snapshot => {
  assertCategory(userId, category);
  const db = openUserDb(userId);
  const before = rowsByIds(db, ids);
  if (!rememberMerchant) {
    transaction(db, () => {
      for (const row of before) update(db, "transactions", row.id as string, { manual_category: category });
    });
    return { transactions: before };
  }
  // Without the dates and references, so that next month's payment is found too.
  const patterns = before.map((row) => {
    const merchant = row.merchant as string;
    return shopText(merchant, merchantName({ merchant, description: row.description as string, counterparty: row.counterparty as string | null }));
  });
  const saved = saveRules(userId, [...new Set(patterns)], category);
  transaction(db, () => {
    for (const row of before) update(db, "transactions", row.id as string, { manual_category: null });
  });
  // An older rule that also matches must not win: rules are newest first, so the new one does.
  return { transactions: before, ...saved };
};

/**
 * Saves "rows containing this text are that category" rules and reports what they replaced. A rule
 * already made for the same text is updated and moved on top.
 */
export const saveRules = (
  userId: string,
  patterns: readonly string[],
  category: TransactionCategory
): { rules: Row[]; createdRules: string[]; replaced: { pattern: string; category: string }[] } => {
  const db = openUserDb(userId);
  const trimmed = [...new Set(patterns.map((pattern) => pattern.trim().slice(0, 2000)).filter(Boolean))];
  const existing = listRules(userId);
  const byText = (pattern: string) =>
    existing.find(
      ({ conditions }) =>
        Object.keys(conditions).every((key) => ["text", "anywhere", "wholeWords"].includes(key)) &&
        conditions.text?.length === 1 &&
        fold(conditions.text[0]) === fold(pattern)
    );
  if (count(db, "rules") + trimmed.filter((pattern) => !byText(pattern)).length > LIMITS.rules) throw new EditError("limit");
  const rules: Row[] = [];
  const replaced: { pattern: string; category: string }[] = [];
  const rowOf = db.prepare("SELECT * FROM rules WHERE id = ?");
  const inputs = trimmed.map((pattern) => {
    const same = byText(pattern);
    if (!same) return { conditions: { text: [pattern] }, actions: { category } };
    rules.push({ ...(rowOf.get(same.id) as Row) });
    if (same.actions.category) replaced.push({ pattern, category: same.actions.category });
    return { conditions: same.conditions, actions: { ...same.actions, transferAccountId: undefined, notTransfer: undefined, category } };
  });
  return { rules, createdRules: createRules(userId, inputs).created, replaced };
};

export const updateTransaction = (userId: string, id: string, patch: TransactionPatch): Snapshot => {
  const db = openUserDb(userId);
  const before = rowById(db, "transactions", id);
  id = before.id as string;
  if (patch.accountId) rowById(db, "accounts", patch.accountId);
  assertCategory(userId, patch.category);
  const next: Row = {};
  if (patch.accountId) next.account_id = patch.accountId;
  if (patch.date && patch.date !== before.date) {
    next.date = patch.date;
    next.value_date = null;
    next.seq = nextSeq(db, (patch.accountId ?? before.account_id) as string, patch.date);
  }
  if (patch.amount !== undefined) next.amount = round2(patch.amount);
  if (next.amount !== undefined || next.date !== undefined || next.account_id !== undefined) next.balance_after = null;
  if (patch.merchant) {
    next.merchant = patch.merchant;
    if (patch.merchant !== before.merchant) next.merchant_edited = 1;
  }
  if (patch.description) next.description = patch.description;
  if (patch.category) next.manual_category = patch.category;
  // The first edit of an imported row keeps what the statement said, or a later import would add it again.
  const identity = next.amount !== undefined || next.date !== undefined || next.description !== undefined || next.account_id !== undefined;
  // A row moved by hand also keeps its statement's account, where the next import looks for it.
  if (identity && before.source === "import") {
    const original: RowIdentity = before.original
      ? (JSON.parse(String(before.original)) as RowIdentity)
      : {
          date: before.date as string,
          amount: before.amount as number,
          description: before.description as string,
          counterparty: (before.counterparty as string | null) ?? undefined,
          balanceAfter: (before.balance_after as number | null) ?? undefined,
        };
    if (next.account_id !== undefined && next.account_id !== before.account_id) original.accountId ??= before.account_id as string;
    next.original = JSON.stringify(original);
  }
  update(db, "transactions", id, next);
  if (patch.internal !== undefined) setInternal(userId, [id], patch.internal);
  if (patch.moneyBack !== undefined) setMoneyBack(userId, id, patch.moneyBack);
  return { transactions: [before] };
};

export const deleteTransactions = (userId: string, ids: readonly string[]): Snapshot => {
  const db = openUserDb(userId);
  const before = rowsByIds(db, ids);
  transaction(db, () => {
    const statement = db.prepare("DELETE FROM transactions WHERE id = ?");
    for (const row of before) statement.run(row.id);
  });
  return { transactions: before };
};

/* ---------- Accounts ---------- */

export const addAccount = (userId: string, input: NewAccountInput): string => {
  requireNoDemo(userId, input.clearDemo);
  if (count(openUserDb(userId), "accounts") >= LIMITS.accounts) throw new EditError("limit");
  if (input.installment && input.type !== "debt") throw new EditError("invalid");
  // No date: the figure is the opening balance, so everything entered afterwards moves it.
  return createAccount(userId, {
    name: input.name,
    currency: input.currency,
    type: input.type,
    kind: input.kind,
    balance: input.balance,
    installment: input.installment,
  });
};

export const updateAccount = (userId: string, id: string, patch: AccountPatch, rates: Record<string, number> = {}): Snapshot => {
  const db = openUserDb(userId);
  const before = rowById(db, "accounts", id);
  const next: Row = {};
  const debt = (patch.type ?? before.type) === "debt";
  if (patch.installment && !debt) throw new EditError("invalid");
  if (patch.name) next.name = patch.name;
  if (patch.type) next.type = patch.type;
  if (patch.kind) next.kind = patch.kind;
  if (patch.balance !== undefined) {
    // "I have X on day D": store the opening balance that makes it so. Unlike a dated anchor, an
    // entry added later for that same day then still moves the balance, as cash spending should.
    const asOf = patch.balanceDate ?? format(new Date(), "yyyy-MM-dd");
    const flow = db
      .prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE account_id = ? AND date <= ?")
      .get(id, asOf) as { total: number };
    next.balance = round2(patch.balance - Number(flow.total) - mirroredFlow(userId, id, asOf, rates));
    next.balance_date = null;
  }
  // Renaming does not bring the figure up to date, so it must not look like it.
  if (patch.balance !== undefined || patch.installment !== undefined) next.updated_at = Date.now();
  if (patch.installment === null || (!debt && before.installment_payments !== null)) {
    Object.assign(next, { installment_payments: null, installment_amount: null, installment_balance: null });
  }
  return transaction(db, () => {
    update(db, "accounts", id, next);
    if (patch.installment) {
      update(db, "accounts", id, {
        installment_payments: patch.installment.payments,
        installment_amount: round2(patch.installment.amount),
        installment_balance: Math.abs(balanceNow(userId, id, rates)),
      });
    }
    return { accounts: [before] };
  });
};

/** The balance the dashboard shows for an account: its opening one and every row, mirrored ones too. */
const balanceNow = (userId: string, id: string, rates: Record<string, number>): number => {
  const db = openUserDb(userId);
  const { balance, balance_date: day } = rowById(db, "accounts", id) as { balance: number | null; balance_date: string | null };
  const flow = db
    .prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE account_id = ?1 AND (?2 IS NULL OR date > ?2)")
    .get(id, balance === null ? null : day) as { total: number };
  return round2((balance ?? 0) + Number(flow.total) + mirroredFlow(userId, id, "9999-12-31", rates) - (balance === null || !day ? 0 : mirroredFlow(userId, id, day, rates)));
};

/** What rules add to a virtual account up to `asOf`: its balance counts it like its own rows. */
const mirroredFlow = (userId: string, accountId: string, asOf: string, rates: Record<string, number>): number => {
  const db = openUserDb(userId);
  const accounts = db.prepare("SELECT id, type, currency, kind FROM accounts").all() as unknown as Parameters<typeof applyRules>[1];
  if (accounts.find((account) => account.id === accountId)?.type === "bank") return 0;
  const rows = db.prepare("SELECT * FROM transactions").all() as unknown as Parameters<typeof applyRules>[2];
  return applyRules(userId, accounts, rows, rates)
    .mirrors.filter((row) => row.accountId === accountId && row.date <= asOf)
    .reduce((sum, row) => sum + row.amount, 0);
};

/** Removes the account with its transactions and planned payments. */
export const deleteAccount = (userId: string, id: string): Snapshot => {
  const db = openUserDb(userId);
  const account = rowById(db, "accounts", id);
  const owned = (table: string) =>
    (db.prepare(`SELECT * FROM ${table} WHERE account_id = ? ORDER BY rowid`).all(id) as Row[]).map((row) => ({ ...row }));
  const snapshot = { accounts: [account], transactions: owned("transactions"), planned: owned("planned_transactions") };
  db.prepare("DELETE FROM accounts WHERE id = ?").run(id);
  return snapshot;
};

/* ---------- Planned ---------- */

/** Returns the new ids. */
export const addPlanned = (userId: string, items: readonly PlannedInput[], clearDemo = false): string[] => {
  requireNoDemo(userId, clearDemo);
  const db = openUserDb(userId);
  for (const item of items) {
    rowById(db, "accounts", item.accountId);
    assertCategory(userId, item.category);
  }
  if (count(db, "planned_transactions") + items.length > LIMITS.planned) throw new EditError("limit");
  const rows = items.map((item) => ({ ...item, id: crypto.randomUUID() }));
  insertPlanned(userId, rows);
  return rows.map((row) => row.id);
};

export const updatePlanned = (userId: string, id: string, patch: Partial<PlannedInput>): Snapshot => {
  assertCategory(userId, patch.category);
  const db = openUserDb(userId);
  const before = rowById(db, "planned_transactions", id);
  if (patch.accountId) rowById(db, "accounts", patch.accountId);
  const next: Row = {};
  if (patch.accountId) next.account_id = patch.accountId;
  if (patch.date) next.date = patch.date;
  if (patch.amount !== undefined) next.amount = round2(patch.amount);
  if (patch.description) {
    next.description = patch.description;
    next.counterparty = null;
  }
  if (patch.category) next.category = patch.category;
  update(db, "planned_transactions", id, next);
  return { planned: [before] };
};

export const deletePlanned = (userId: string, id: string): Snapshot => {
  const db = openUserDb(userId);
  const before = rowById(db, "planned_transactions", id);
  db.prepare("DELETE FROM planned_transactions WHERE id = ?").run(id);
  return { planned: [before] };
};

/* ---------- Rules ---------- */

export const deleteRule = (userId: string, id: string): Snapshot => {
  const before = rowById(openUserDb(userId), "rules", id);
  deleteRules(userId, [id]);
  return { rules: [before] };
};
