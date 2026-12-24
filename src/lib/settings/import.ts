/** Loads a JSON export into an account that has no data yet: validated strictly, all or nothing. */
import { z } from "zod";
import { CATEGORY_COLORS } from "@/lib/categories";
import { round2, SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { openUserDb, transaction } from "@/lib/db";
import { DISPLAY_CURRENCY_SETTING } from "@/lib/dataset";
import { LIMITS } from "@/lib/dataset/edit";
import { removeDemo } from "@/lib/demo/load";
import type { TransactionCategory } from "@/types/bank";
import { hasContent } from "./account";
import { EXPORT_FORMAT, EXPORT_VERSION } from "./export";

export const MAX_IMPORT_BYTES = 50 * 1024 * 1024;

export class ImportError extends Error {
  constructor(readonly code: "invalid_file" | "unsupported_version" | "not_empty") {
    super(code);
    this.name = "ImportError";
  }
}

const id = z.string().regex(/^[\w-]{1,64}$/);
const text = z.string().max(20_000);
const day = z.iso.date();
const money = z.number().min(-1e15).max(1e15);
const time = z.number().int().min(0).max(1e14);
const category = z.enum(Object.keys(CATEGORY_COLORS) as [TransactionCategory, ...TransactionCategory[]]);
/**
 * An array checked one item at a time, stopping at the first bad one. `z.array(item)` would collect an
 * issue for every field of every item, so a few megabytes of junk took gigabytes of memory.
 */
const list = <T extends z.ZodType>(item: T, max: number) =>
  z
    .array(z.unknown())
    .max(max)
    .transform((values, context) => {
      const parsed: z.output<T>[] = [];
      for (const value of values) {
        const result = item.safeParse(value);
        if (!result.success) {
          context.addIssue({ code: "custom" });
          return z.NEVER;
        }
        parsed.push(result.data);
      }
      return parsed;
    });

const anchor = z.strictObject({ balance: money.nullable(), date: day.nullable() });

const Export = z.strictObject({
  format: z.literal(EXPORT_FORMAT),
  version: z.literal(EXPORT_VERSION),
  exportedAt: z.iso.datetime(),
  settings: z.strictObject({ displayCurrency: z.enum(SUPPORTED_CURRENCIES).optional() }),
  accounts: list(
    z.strictObject({
      id,
      name: text,
      number: z.string().max(64),
      currency: z.string().regex(/^[A-Z]{3}$/),
      kind: z.enum(["Business", "Personal", "Unknown"]),
      type: z.enum(["bank", "cash", "investment", "debt", "deposit"]),
      balance: money.nullable(),
      balanceDate: day.nullable(),
      sourceKey: z.string().max(200).nullable(),
      importId: id.nullable(),
      createdAt: time,
    }),
    500
  ),
  transactions: list(
    z.strictObject({
      id,
      accountId: id,
      date: day,
      valueDate: day.nullable(),
      seq: z.number().int(),
      description: text,
      merchant: text,
      counterparty: text.nullable(),
      counterpartyAccount: text.nullable(),
      amount: money,
      balanceAfter: money.nullable(),
      category,
      manualCategory: category.nullable(),
      isInternal: z.boolean(),
      refundOf: id.nullable(),
      externalId: z.string().max(200).nullable(),
      transferOf: id.nullable(),
      linkImportId: id.nullable(),
      categoryBeforeLink: category.nullable(),
      original: z
        .strictObject({
          date: day,
          amount: money,
          description: text,
          counterparty: text.optional(),
          balanceAfter: money.optional(),
          accountId: id.optional(),
        })
        .nullable(),
      notTransfer: z.boolean(),
      source: z.enum(["import", "manual", "agent", "demo"]),
      importId: id.nullable(),
      createdAt: time,
    }),
    LIMITS.transactions
  ),
  planned: list(
    z.strictObject({
      id,
      accountId: id,
      date: day,
      description: text,
      counterparty: text.nullable(),
      amount: money,
      category: category.nullable(),
      createdAt: time,
    }),
    LIMITS.planned
  ),
  imports: list(
    z.strictObject({
      id,
      status: z.enum(["confirmed", "undone"]),
      createdAt: time,
      updatedAt: time,
      confirmedAt: time,
      files: list(text, 100),
      accounts: list(text, 500),
      added: z.number().int().min(0),
      skipped: z.number().int().min(0),
      accountsCreated: z.number().int().min(0),
      anchors: list(z.strictObject({ accountId: id, before: anchor, after: anchor }), 500),
      stated: list(anchor.extend({ accountId: id }), 500),
      repeated: list(id, LIMITS.transactions),
    }),
    10_000
  ),
  // A rule remembers a whole merchant name, which in imported rows can be a long description.
  categoryRules: list(z.strictObject({ id, pattern: text.trim().min(1), category, createdAt: time }), LIMITS.rules),
  recipes: list(
    z.strictObject({
      id,
      fingerprint: z.string().min(1).max(500),
      name: text,
      code: z.string().max(200_000),
      createdAt: time,
      lastUsedAt: time.nullable(),
    }),
    1000
  ),
  chats: list(
    z.strictObject({
      id,
      title: text,
      createdAt: time,
      updatedAt: time,
      messages: list(
        z.strictObject({ id, role: z.string().max(32), content: z.string().max(2_000_000), createdAt: time }),
        10_000
      ),
    }),
    5000
  ),
});

export type AccountExport = z.infer<typeof Export>;

const unique = (values: string[]): boolean => new Set(values).size === values.length;

const consistent = (data: AccountExport): boolean => {
  const accounts = new Set(data.accounts.map((account) => account.id));
  const transactions = new Set(data.transactions.map((row) => row.id));
  return (
    [data.accounts, data.transactions, data.planned, data.imports, data.categoryRules, data.recipes, data.chats].every((rows) =>
      unique(rows.map((row) => row.id))
    ) &&
    unique(data.chats.flatMap((chat) => chat.messages.map((message) => message.id))) &&
    unique(data.categoryRules.map((rule) => rule.pattern)) &&
    unique(data.recipes.map((recipe) => recipe.fingerprint)) &&
    [...data.transactions, ...data.planned].every((row) => accounts.has(row.accountId)) &&
    data.transactions.every((row) =>
      [row.refundOf, row.transferOf].every((other) => other === null || transactions.has(other))
    )
  );
};

/** Far above any real copy. Millions of tiny objects would take gigabytes just to read. */
const MAX_OBJECTS = 2_000_000;

const tooManyObjects = (json: string): boolean => {
  const open = /[{[]/g;
  for (let count = 0; open.test(json); count += 1) if (count >= MAX_OBJECTS) return true;
  return false;
};

/** Error details are dropped on purpose: they would quote the file's financial data. */
export const parseExport = (json: string): AccountExport => {
  let value: unknown;
  if (tooManyObjects(json)) throw new ImportError("invalid_file");
  try {
    value = JSON.parse(json.replace(/^\uFEFF/, ""));
  } catch {
    throw new ImportError("invalid_file");
  }
  const header = z.object({ format: z.literal(EXPORT_FORMAT), version: z.number() }).safeParse(value);
  if (header.success && header.data.version !== EXPORT_VERSION) throw new ImportError("unsupported_version");
  const result = Export.safeParse(value);
  if (!result.success || !consistent(result.data)) throw new ImportError("invalid_file");
  return result.data;
};

/** Writes the whole file in one transaction; demo data is replaced, anything else refuses it. */
export const importData = (userId: string, data: AccountExport): { accounts: number; transactions: number } => {
  const db = openUserDb(userId);
  const insert = (table: string, columns: string) =>
    db.prepare(`INSERT INTO ${table} (${columns}) VALUES (${columns.split(",").map(() => "?").join(",")})`);

  transaction(db, () => {
    if (hasContent(userId)) throw new ImportError("not_empty");
    // Also forgets the undo snapshot, which could bring demo rows back next to the imported ones.
    removeDemo(userId);

    // Records left from data deleted by hand describe nothing any more.
    db.prepare("DELETE FROM import_drafts WHERE status != 'draft'").run();

    const account = insert("accounts", "id,name,number,currency,kind,type,balance,balance_date,source_key,import_id,created_at");
    for (const a of data.accounts) {
      // As when an account is created: never more of the number than its last four digits.
      const digits = a.number.replace(/\D/g, "");
      const number = digits ? `**** ${digits.slice(-4)}` : "";
      account.run(a.id, a.name, number, a.currency, a.kind, a.type, a.balance, a.balanceDate, a.sourceKey, a.importId,
        a.createdAt);
    }
    const row = insert(
      "transactions",
      "id,account_id,date,value_date,seq,description,merchant,counterparty,counterparty_account,amount,balance_after,category,manual_category,is_internal,refund_of,external_id,transfer_of,link_import_id,category_before_link,original,not_transfer,source,import_id,created_at"
    );
    for (const t of data.transactions) {
      row.run(t.id, t.accountId, t.date, t.valueDate, t.seq, t.description, t.merchant, t.counterparty,
        t.counterpartyAccount, round2(t.amount), t.balanceAfter, t.category, t.manualCategory,
        t.isInternal ? 1 : 0, t.refundOf, t.externalId, t.transferOf, t.linkImportId, t.categoryBeforeLink,
        t.original ? JSON.stringify(t.original) : null, t.notTransfer ? 1 : 0, t.source, t.importId, t.createdAt);
    }
    const planned = insert("planned_transactions", "id,account_id,date,description,counterparty,amount,category,created_at");
    for (const p of data.planned) {
      planned.run(p.id, p.accountId, p.date, p.description, p.counterparty, round2(p.amount), p.category, p.createdAt);
    }
    const record = insert("import_drafts", "id,status,data,created_at,updated_at");
    for (const { createdAt, updatedAt, ...summary } of data.imports) {
      record.run(summary.id, summary.status, JSON.stringify(summary), createdAt, updatedAt);
    }
    const rule = insert("category_rules", "id,pattern,category,created_at");
    for (const r of data.categoryRules) rule.run(r.id, r.pattern, r.category, r.createdAt);
    const recipe = insert("recipes", "id,fingerprint,name,code,created_at,last_used_at");
    for (const r of data.recipes) recipe.run(r.id, r.fingerprint, r.name, r.code, r.createdAt, r.lastUsedAt);
    const chat = insert("chats", "id,title,created_at,updated_at");
    const message = insert("messages", "id,chat_id,role,content,created_at");
    for (const c of data.chats) {
      chat.run(c.id, c.title, c.createdAt, c.updatedAt);
      for (const m of c.messages) message.run(m.id, c.id, m.role, m.content, m.createdAt);
    }
    if (data.settings.displayCurrency) {
      db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(
        DISPLAY_CURRENCY_SETTING,
        JSON.stringify(data.settings.displayCurrency)
      );
    }
  });
  return { accounts: data.accounts.length, transactions: data.transactions.length };
};
