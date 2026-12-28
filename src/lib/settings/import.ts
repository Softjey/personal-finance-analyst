/** Loads a JSON export into an account that has no data yet: validated strictly, all or nothing. */
import { HIDDEN_REGULAR_LIMIT, HIDDEN_REGULAR_SETTING } from "@/lib/settings/regular";
import { isCustomId, layoutSchema } from "@/lib/dashboard/layout";
import { CHART_LIMITS, LAYOUT_SETTING } from "@/lib/dashboard/store";
import { z } from "zod";
import { CAPITAL_SETTING } from "@/lib/settings/capital";
import { HAS_BUSINESS_SETTING } from "@/lib/settings/business";
import { CATEGORY_COLORS } from "@/lib/categories";
import { round2, SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { openUserDb, transaction } from "@/lib/db";
import { DISPLAY_CURRENCY_SETTING } from "@/lib/dataset";
import { LIMITS } from "@/lib/dataset/edit";
import { removeDemo } from "@/lib/demo/load";
import { PERSONAL_LIMITS, ruleActionsSchema, ruleConditionsSchema, withoutLabel } from "@/lib/personal/schemas";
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
// Own categories have their own ids, so they are checked against the file in `consistent`.
const category = z.string().min(1).max(64);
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

/** Files made while there were labels may hold rules that did nothing but label. */
const withoutLabelOnlyRules = (rules: unknown): unknown =>
  Array.isArray(rules)
    ? rules.filter((rule: { actions?: unknown } | null) => !rule?.actions || typeof rule.actions !== "object" || Object.keys(withoutLabel(rule.actions)).length > 0)
    : rules;

const Export = z.strictObject({
  format: z.literal(EXPORT_FORMAT),
  version: z.literal(EXPORT_VERSION),
  exportedAt: z.iso.datetime(),
  settings: z.strictObject({
    displayCurrency: z.enum(SUPPORTED_CURRENCIES).optional(),
    hiddenRegular: z.array(z.string().min(1).max(300)).max(HIDDEN_REGULAR_LIMIT).optional(),
    dashboardLayout: layoutSchema.optional(),
    hasBusiness: z.boolean().optional(),
    capital: z.strictObject({ investments: z.boolean(), debts: z.boolean(), deposits: z.boolean() }).optional(),
  }),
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
      updatedAt: time.optional(),
      installment: z
        .strictObject({ payments: z.number().int().min(1).max(600), amount: money, balance: money.nullable() })
        .optional(),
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
      merchantEdited: z.boolean().default(false),
      /** Files made while there were labels have them; they are read and dropped. */
      labels: z.string().max(2000).nullable().optional(),
      moneyBackCategory: category.nullable().default(null),
      moneyBack: money.nullable().default(null),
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
  // Files made before the personal model have "contains" rules instead of `rules`.
  categoryRules: list(z.strictObject({ id, pattern: text.trim().min(1), category, createdAt: time }), LIMITS.rules).default([]),
  categories: list(
    z.strictObject({
      id: z.string().min(1).max(64),
      name: z.string().max(40).nullable(),
      group: z.string().max(64).nullable(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable(),
      hidden: z.boolean(),
      replacedBy: z.string().max(64).nullable(),
      removed: z.boolean(),
      createdAt: time,
    }),
    PERSONAL_LIMITS.categories + 100
  ).default([]),
  categoryGroups: list(
    z.strictObject({
      id: z.string().min(1).max(64),
      name: z.string().max(40).nullable(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable(),
      removed: z.boolean(),
      createdAt: time,
    }),
    PERSONAL_LIMITS.groups + 100
  ).default([]),
  rules: z.preprocess(
    withoutLabelOnlyRules,
    list(
    z.strictObject({
      id,
      position: z.number().int(),
      enabled: z.boolean(),
      conditions: ruleConditionsSchema,
      actions: z.preprocess(
        (actions) => (actions && typeof actions === "object" ? withoutLabel(actions) : actions),
        ruleActionsSchema
      ),
      createdBy: z.string().max(16),
      createdAt: time,
      updatedAt: time,
    }),
    LIMITS.rules
  )).default([]),
  ownAccounts: list(
    z.strictObject({ id, name: z.string().min(1).max(80), digits: z.string().regex(/^\d{0,64}$/), createdAt: time }),
    PERSONAL_LIMITS.ownAccounts
  ).default([]),
  memory: list(
    z.strictObject({ id, text: z.string().min(1).max(500), createdBy: z.string().max(16), createdAt: time, updatedAt: time }),
    PERSONAL_LIMITS.notes
  ).default([]),
  recipes: list(
    z.strictObject({
      id,
      fingerprint: z.string().min(1).max(500),
      name: text,
      code: z.string().max(200_000),
      answers: z.string().max(150_000).optional(),
      createdAt: time,
      lastUsedAt: time.nullable(),
    }),
    1000
  ),
  dashboardCharts: list(
    z.strictObject({
      id: z.string().refine(isCustomId),
      title: z.string().min(1).max(CHART_LIMITS.title),
      description: z.string().max(CHART_LIMITS.description),
      definition: z.strictObject({
        query: z.json().refine((query) => JSON.stringify(query).length <= CHART_LIMITS.query),
        code: z.string().min(1).max(CHART_LIMITS.code),
      }),
      basedOn: z.string().max(64).nullable(),
      createdBy: z.enum(["chat", "mcp", "user"]),
      createdAt: time,
      updatedAt: time,
    }),
    CHART_LIMITS.charts
  ).default([]),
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

/** Every category a row or rule names is built in or comes with the file. */
const knownCategories = (data: AccountExport): boolean => {
  const known = new Set([...Object.keys(CATEGORY_COLORS), ...data.categories.map((item) => item.id)]);
  const used = [
    ...data.transactions.flatMap((row) => [row.category, row.manualCategory, row.categoryBeforeLink, row.moneyBackCategory]),
    ...data.planned.map((row) => row.category),
    ...data.categoryRules.map((rule) => rule.category),
    ...data.rules.flatMap((rule) => [rule.actions.category, ...(rule.actions.split ?? []).map((part) => part.category)]),
    ...data.categories.map((item) => item.replacedBy),
  ];
  return used.every((value) => value === null || value === undefined || known.has(value));
};

const consistent = (data: AccountExport): boolean => {
  const accounts = new Set(data.accounts.map((account) => account.id));
  const transactions = new Set(data.transactions.map((row) => row.id));
  return (
    [data.accounts, data.transactions, data.planned, data.imports, data.categoryRules, data.recipes, data.chats,
      data.categories, data.categoryGroups, data.rules, data.ownAccounts, data.memory, data.dashboardCharts].every((rows) =>
      unique(rows.map((row) => row.id))
    ) &&
    unique(data.chats.flatMap((chat) => chat.messages.map((message) => message.id))) &&
    unique(data.categoryRules.map((rule) => rule.pattern)) &&
    knownCategories(data) &&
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

    const account = insert(
      "accounts",
      "id,name,number,currency,kind,type,balance,balance_date,source_key,import_id,created_at,updated_at,installment_payments,installment_amount,installment_balance"
    );
    for (const a of data.accounts) {
      // As when an account is created: never more of the number than its last four digits.
      const digits = a.number.replace(/\D/g, "");
      const number = digits ? `**** ${digits.slice(-4)}` : "";
      account.run(a.id, a.name, number, a.currency, a.kind, a.type, a.balance, a.balanceDate, a.sourceKey, a.importId,
        a.createdAt, a.updatedAt ?? null, a.installment?.payments ?? null, a.installment?.amount ?? null,
        a.installment?.balance ?? null);
    }
    const row = insert(
      "transactions",
      "id,account_id,date,value_date,seq,description,merchant,counterparty,counterparty_account,amount,balance_after,category,manual_category,is_internal,refund_of,external_id,transfer_of,link_import_id,category_before_link,original,not_transfer,source,import_id,created_at,merchant_edited,money_back_category,money_back"
    );
    for (const t of data.transactions) {
      row.run(t.id, t.accountId, t.date, t.valueDate, t.seq, t.description, t.merchant, t.counterparty,
        t.counterpartyAccount, round2(t.amount), t.balanceAfter, t.category, t.manualCategory,
        t.isInternal ? 1 : 0, t.refundOf, t.externalId, t.transferOf, t.linkImportId, t.categoryBeforeLink,
        t.original ? JSON.stringify(t.original) : null, t.notTransfer ? 1 : 0, t.source, t.importId, t.createdAt,
        t.merchantEdited ? 1 : 0, t.moneyBackCategory, t.moneyBack);
    }
    const planned = insert("planned_transactions", "id,account_id,date,description,counterparty,amount,category,created_at");
    for (const p of data.planned) {
      planned.run(p.id, p.accountId, p.date, p.description, p.counterparty, round2(p.amount), p.category, p.createdAt);
    }
    const record = insert("import_drafts", "id,status,data,created_at,updated_at");
    for (const { createdAt, updatedAt, ...summary } of data.imports) {
      record.run(summary.id, summary.status, JSON.stringify(summary), createdAt, updatedAt);
    }
    const category = insert("categories", "id,name,group_id,color,hidden,replaced_by,removed,created_at");
    for (const c of data.categories) {
      category.run(c.id, c.name, c.group, c.color, c.hidden ? 1 : 0, c.replacedBy, c.removed ? 1 : 0, c.createdAt);
    }
    const group = insert("category_groups", "id,name,color,removed,created_at");
    for (const g of data.categoryGroups) group.run(g.id, g.name, g.color, g.removed ? 1 : 0, g.createdAt);
    const rule = insert("rules", "id,position,enabled,conditions,actions,created_by,created_at,updated_at");
    for (const r of data.rules) {
      rule.run(r.id, r.position, r.enabled ? 1 : 0, JSON.stringify(r.conditions), JSON.stringify(r.actions), r.createdBy,
        r.createdAt, r.updatedAt);
    }
    // Old files: newest first, after any rules of the new kind.
    const lastPosition = Math.max(0, ...data.rules.map((r) => r.position));
    [...data.categoryRules]
      .sort((a, b) => b.createdAt - a.createdAt)
      .forEach((r, index) => {
        rule.run(r.id, lastPosition + index + 1, 1, JSON.stringify({ text: [r.pattern], anywhere: true }),
          JSON.stringify({ category: r.category }), "migrated", r.createdAt, r.createdAt);
      });
    const own = insert("own_accounts", "id,name,digits,created_at");
    for (const a of data.ownAccounts) own.run(a.id, a.name, a.digits, a.createdAt);
    const note = insert("memory_notes", "id,text,created_by,created_at,updated_at");
    for (const n of data.memory) note.run(n.id, n.text, n.createdBy, n.createdAt, n.updatedAt);
    const recipe = insert("recipes", "id,fingerprint,name,code,answers,created_at,last_used_at");
    for (const r of data.recipes) recipe.run(r.id, r.fingerprint, r.name, r.code, r.answers ?? null, r.createdAt, r.lastUsedAt);
    const chat = insert("chats", "id,title,created_at,updated_at");
    const message = insert("messages", "id,chat_id,role,content,created_at");
    for (const c of data.chats) {
      chat.run(c.id, c.title, c.createdAt, c.updatedAt);
      for (const m of c.messages) message.run(m.id, c.id, m.role, m.content, m.createdAt);
    }
    const chartRow = insert("dashboard_charts", "id,title,description,definition,based_on,created_by,created_at,updated_at");
    for (const c of data.dashboardCharts) {
      chartRow.run(c.id, c.title, c.description, JSON.stringify(c.definition), c.basedOn, c.createdBy, c.createdAt, c.updatedAt);
    }
    const setting = db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)");
    const { displayCurrency, hiddenRegular, dashboardLayout, hasBusiness, capital } = data.settings;
    if (dashboardLayout) setting.run(LAYOUT_SETTING, JSON.stringify(dashboardLayout));
    if (displayCurrency) setting.run(DISPLAY_CURRENCY_SETTING, JSON.stringify(displayCurrency));
    if (hiddenRegular) setting.run(HIDDEN_REGULAR_SETTING, JSON.stringify(hiddenRegular));
    if (hasBusiness !== undefined) setting.run(HAS_BUSINESS_SETTING, JSON.stringify(hasBusiness));
    if (capital) setting.run(CAPITAL_SETTING, JSON.stringify(capital));
  });
  return { accounts: data.accounts.length, transactions: data.transactions.length };
};
