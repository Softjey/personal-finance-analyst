/** A read of everything already stored that a draft is compared with. Demo data is never part of it. */
import { createHash, createHmac, randomBytes } from "node:crypto";
import { openUserDb } from "@/lib/db";
import { getSetting, setSetting, type RowIdentity } from "@/lib/dataset/store";
import { accountKeys } from "@/lib/import/postprocess/normalize";
import type { AccountKind, AccountType, TransactionCategory } from "@/types/bank";

export const shortHash = (value: string): string => createHash("sha256").update(value).digest("hex").slice(0, 16);

const SALT_SETTING = "import.numberSalt";

/** Salted per user, so equal numbers of two users give unrelated values. Empty for partial numbers. */
export const numberHashes = (userId: string, number: string | undefined): string[] => {
  const keys = accountKeys(number);
  if (keys.length === 0) return [];
  let salt = getSetting<string>(userId, SALT_SETTING);
  if (!salt) setSetting(userId, SALT_SETTING, (salt = randomBytes(32).toString("hex")));
  return keys.map((key) => createHmac("sha256", salt).update(key).digest("hex"));
};

/** As `sameAccountNumber`: two full IBANs must be equal as a whole. */
export const sameHashes = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === 3 && b.length === 3 ? a[0] === b[0] : a.some((hash) => b.includes(hash));

export interface StoredAccount {
  id: string;
  name: string;
  number: string;
  currency: string;
  kind: AccountKind;
  type: AccountType;
  balance: number | null;
  balanceDate: string | null;
  hashes: string[];
  sourceKey: string | null;
  /** Latest known balance. */
  closingBalance?: number;
}

export interface StoredRow {
  id: string;
  accountId: string;
  date: string;
  amount: number;
  currency: string;
  description: string;
  merchant: string;
  /** Set by hand. */
  manualCategory: TransactionCategory | null;
  counterparty?: string;
  counterpartyAccount?: string;
  balanceAfter?: number;
  externalId?: string;
  category: TransactionCategory;
  isInternal: boolean;
  transferOf: string | null;
  refundOf: string | null;
  /** As the statement had it, when the row was edited since; duplicates are found by this. */
  original?: RowIdentity;
  /** The user said it is not a transfer (or gave it another category), so nothing links it. */
  notTransfer: boolean;
}

export interface Stored {
  accounts: StoredAccount[];
  rows: StoredRow[];
  hasDemo: boolean;
}

export const loadStored = (userId: string): Stored => {
  const db = openUserDb(userId);
  const accountRows = db.prepare("SELECT * FROM accounts ORDER BY created_at, rowid").all() as Record<string, unknown>[];
  const rows = (
    db
      .prepare(
        `SELECT t.id, t.account_id AS accountId, t.date, t.amount, a.currency, t.description, t.counterparty,
           t.merchant, t.manual_category AS manualCategory,
           t.counterparty_account AS counterpartyAccount, t.balance_after AS balanceAfter, t.external_id AS externalId,
           t.category, t.is_internal AS isInternal, t.original,
           (t.not_transfer = 1 OR COALESCE(t.manual_category != 'Internal Transfer', 0)) AS notTransfer,
           (SELECT o.id FROM transactions o WHERE o.id = t.transfer_of) AS transferOf,
           (SELECT o.id FROM transactions o WHERE o.id = t.refund_of) AS refundOf
         FROM transactions t JOIN accounts a ON a.id = t.account_id WHERE a.is_demo = 0 ORDER BY t.date, t.seq, t.rowid`
      )
      .all() as Record<string, unknown>[]
  ).map((row) => ({
    ...(row as unknown as StoredRow),
    counterparty: (row.counterparty as string | null) ?? undefined,
    counterpartyAccount: (row.counterpartyAccount as string | null) ?? undefined,
    balanceAfter: (row.balanceAfter as number | null) ?? undefined,
    externalId: (row.externalId as string | null) ?? undefined,
    isInternal: row.isInternal === 1,
    original: row.original ? (JSON.parse(String(row.original)) as RowIdentity) : undefined,
    notTransfer: row.notTransfer === 1,
  }));

  const sums = new Map<string, { total: number; after: number }>();
  const anchors = new Map(accountRows.map((row) => [String(row.id), row.balance_date as string | null]));
  for (const row of rows) {
    const sum = sums.get(row.accountId) ?? { total: 0, after: 0 };
    sum.total += row.amount;
    const anchor = anchors.get(row.accountId);
    if (anchor && row.date > anchor) sum.after += row.amount;
    sums.set(row.accountId, sum);
  }

  return {
    accounts: accountRows
      .filter((row) => row.is_demo !== 1)
      .map((row) => {
        const sum = sums.get(String(row.id)) ?? { total: 0, after: 0 };
        const balance = row.balance as number | null;
        const balanceDate = row.balance_date as string | null;
        return {
          id: String(row.id),
          name: String(row.name),
          number: String(row.number),
          currency: String(row.currency),
          kind: row.kind as AccountKind,
          type: row.type as AccountType,
          balance,
          balanceDate,
          hashes: row.number_hash ? (JSON.parse(String(row.number_hash)) as string[]) : [],
          sourceKey: row.source_key as string | null,
          ...(balance === null ? {} : { closingBalance: Math.round((balance + (balanceDate ? sum.after : sum.total)) * 100) / 100 }),
        };
      }),
    rows,
    hasDemo: accountRows.some((row) => row.is_demo === 1),
  };
};
