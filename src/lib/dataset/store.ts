/** Writes and simple reads of one user's data. Import, agent tools and settings build on these. */
import { randomUUID } from "node:crypto";
import { openUserDb, transaction } from "@/lib/db";
import { round2 } from "@/lib/currencies";
import { createRules, listRules } from "@/lib/personal/store";
import type { AccountKind, AccountType, Installment, TransactionCategory } from "@/types/bank";

export interface NewAccount {
  id?: string;
  name: string;
  currency: string;
  kind?: AccountKind;
  type?: AccountType;
  /** Full or partial account number; only the last 4 digits are stored. */
  number?: string;
  /** Known balance at the end of `balanceDate`. Without a date it is the opening balance. */
  balance?: number | null;
  balanceDate?: string | null;
  isDemo?: boolean;
  importId?: string | null;
  installment?: Installment | null;
}

export interface NewTransaction {
  id?: string;
  accountId: string;
  /** yyyy-MM-dd */
  date: string;
  valueDate?: string | null;
  /** Order within one day, ascending. */
  seq?: number;
  description: string;
  merchant?: string;
  counterparty?: string | null;
  counterpartyAccount?: string | null;
  /** In the account currency; negative is money out. */
  amount: number;
  balanceAfter?: number | null;
  category: TransactionCategory;
  isInternal?: boolean;
  refundOf?: string | null;
  /** The bank's own id of the operation. */
  externalId?: string | null;
  source?: "import" | "manual" | "agent" | "demo";
  importId?: string | null;
  /** Set when the stored values differ from the statement's. */
  original?: RowIdentity | null;
  notTransfer?: boolean;
}

/** The fields that identify an imported row, as its statement had them. */
export interface RowIdentity {
  date: string;
  amount: number;
  description: string;
  counterparty?: string;
  balanceAfter?: number;
  /** Set when the row was moved by hand: the account its statement belongs to. */
  accountId?: string;
}

export interface NewPlannedTransaction {
  id?: string;
  accountId: string;
  date: string;
  description: string;
  amount: number;
  category?: TransactionCategory | null;
  counterparty?: string | null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// Date.parse rolls "2026-02-30" over to March, but the reader rejects it, so require a round trip.
const assertDate = (date: string): void => {
  const time = ISO_DATE.test(date) ? Date.parse(date) : NaN;
  if (Number.isNaN(time) || !new Date(time).toISOString().startsWith(date)) throw new Error(`Invalid date: ${date}`);
};

const assertRow = (date: string, amount: number): void => {
  assertDate(date);
  if (!Number.isFinite(amount)) throw new Error("Invalid amount");
};

export const createAccount = (userId: string, account: NewAccount): string => {
  // A code Intl cannot format would break every page that shows the account.
  const currency = account.currency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error("Invalid currency code");
  if (account.balanceDate) assertDate(account.balanceDate);
  if (account.balance != null && !Number.isFinite(account.balance)) throw new Error("Invalid balance");
  const id = account.id ?? randomUUID();
  const digits = (account.number ?? "").replace(/\D/g, "");
  openUserDb(userId)
    .prepare(
      `INSERT INTO accounts (id, name, number, currency, kind, type, balance, balance_date, is_demo, import_id, created_at,
         installment_payments, installment_amount, installment_balance)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      account.name,
      digits ? `**** ${digits.slice(-4)}` : "",
      currency,
      account.kind ?? "Personal",
      account.type ?? "bank",
      account.balance ?? null,
      account.balanceDate ?? null,
      account.isDemo ? 1 : 0,
      account.importId ?? null,
      Date.now(),
      account.installment?.payments ?? null,
      account.installment ? round2(account.installment.amount) : null,
      // A new account's balance is all there is to it, so it is what is left to pay.
      account.installment ? round2(Math.abs(account.balance ?? 0)) : null
    );
  return id;
};

/** Inserts all rows or none. Returns their ids in input order. */
export const insertTransactions = (userId: string, rows: readonly NewTransaction[]): string[] => {
  const db = openUserDb(userId);
  const statement = db.prepare(
    `INSERT INTO transactions (id, account_id, date, value_date, seq, description, merchant, counterparty,
       counterparty_account, amount, balance_after, category, is_internal, refund_of, external_id, source, import_id, created_at,
       original, not_transfer)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  return transaction(db, () =>
    rows.map((row, index) => {
      assertRow(row.date, row.amount);
      if (row.valueDate) assertDate(row.valueDate);
      const id = row.id ?? randomUUID();
      statement.run(
        id,
        row.accountId,
        row.date,
        row.valueDate ?? null,
        row.seq ?? index,
        row.description,
        row.merchant?.trim() || row.counterparty?.trim() || row.description,
        row.counterparty ?? null,
        row.counterpartyAccount ?? null,
        round2(row.amount),
        row.balanceAfter ?? null,
        row.category,
        row.isInternal || row.category === "Internal Transfer" ? 1 : 0,
        row.refundOf ?? null,
        row.externalId ?? null,
        row.source ?? "manual",
        row.importId ?? null,
        Date.now(),
        row.original ? JSON.stringify(row.original) : null,
        row.notTransfer ? 1 : 0
      );
      return id;
    })
  );
};

export const insertPlanned = (userId: string, rows: readonly NewPlannedTransaction[]): void => {
  const db = openUserDb(userId);
  const statement = db.prepare(
    `INSERT INTO planned_transactions (id, account_id, date, description, counterparty, amount, category, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  transaction(db, () => {
    for (const row of rows) {
      assertRow(row.date, row.amount);
      statement.run(
        row.id ?? randomUUID(),
        row.accountId,
        row.date,
        row.description,
        row.counterparty ?? null,
        round2(row.amount),
        row.category ?? null,
        Date.now()
      );
    }
  });
};

/** A manual edit; it wins over user rules and the imported category. `null` removes it. */
export const setTransactionCategory = (userId: string, id: string, category: TransactionCategory | null): boolean =>
  openUserDb(userId).prepare("UPDATE transactions SET manual_category = ? WHERE id = ?").run(category, id).changes > 0;

export interface CategoryRule {
  id: string;
  /** The text the row contains. */
  pattern: string;
  category: TransactionCategory;
}

/** The plain "text -> category" rules among the person's rules; the full model is in `lib/personal`. */
export const listCategoryRules = (userId: string): CategoryRule[] =>
  listRules(userId).flatMap(({ id, conditions, actions }) => {
    const pattern = conditions.text?.[0];
    return pattern && actions.category ? [{ id, pattern, category: actions.category }] : [];
  });

/** "Rows containing this text anywhere are that category"; replaces the rule for the same text. */
export const saveCategoryRule = (userId: string, pattern: string, category: TransactionCategory): void => {
  const trimmed = pattern.trim();
  if (!trimmed) throw new Error("Empty rule pattern");
  createRules(userId, [{ conditions: { text: [trimmed], anywhere: true }, actions: { category } }]);
};

export const getSetting = <T>(userId: string, key: string): T | null => {
  const row = openUserDb(userId).prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row ? (JSON.parse(row.value) as T) : null;
};

export const setSetting = (userId: string, key: string, value: unknown): void => {
  openUserDb(userId)
    .prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)")
    .run(key, JSON.stringify(value));
};
