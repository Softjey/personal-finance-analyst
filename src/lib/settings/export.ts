/**
 * Everything a user can take with them: JSON (the format `import.ts` reads) and transactions as CSV.
 * Both are produced a page at a time, so large histories stream. Left out: demo data, secrets and
 * temporary things (undo snapshots, raw uploads, import drafts).
 *
 * The salt and hashes of account numbers stay behind too: with both, whoever holds the file could test
 * guesses of a number. After a move the first import asks once which account a statement belongs to.
 */
import { withoutLabel } from "@/lib/personal/schemas";
import { CAPITAL_SETTING } from "@/lib/settings/capital";
import { HAS_BUSINESS_SETTING } from "@/lib/settings/business";
import { HIDDEN_REGULAR_SETTING } from "@/lib/settings/regular";
import { getLayout, LAYOUT_SETTING } from "@/lib/dashboard/store";
import { fromStored, loadResolver, type StoredRowColumns } from "@/lib/personal/resolver";
import { isSupportedCurrency } from "@/lib/currencies";
import { openUserDb } from "@/lib/db";
import { DISPLAY_CURRENCY_SETTING } from "@/lib/dataset";
import { getSetting } from "@/lib/dataset/store";
import { translate, type Lang } from "@/lib/i18n";
import type { ImportRecord } from "@/lib/import/service";

export const EXPORT_FORMAT = "personal-finance-analyst";
export const EXPORT_VERSION = 1;
const PAGE = 1000;

type Row = Record<string, string | number | null>;
type Table =
  | "accounts"
  | "transactions"
  | "planned_transactions"
  | "rules"
  | "categories"
  | "category_groups"
  | "own_accounts"
  | "memory_notes"
  | "recipes"
  | "chats"
  | "dashboard_charts"
  | "messages"
  | "import_drafts";

const lastRowid = (userId: string, table: Table): number =>
  Number(
    (openUserDb(userId).prepare(`SELECT COALESCE(MAX(rowid), 0) AS n FROM ${table}`).get() as { n: number }).n
  );

/** Rows up to `max` in insertion order. The handle is taken again for every page, never held. */
function* rows(userId: string, table: Table, max: number, where = "1", ...params: string[]): Generator<Row[]> {
  let after = 0;
  for (;;) {
    const page = openUserDb(userId)
      .prepare(`SELECT rowid AS rid, * FROM ${table} WHERE rowid > ? AND rowid <= ? AND ${where} ORDER BY rowid LIMIT ?`)
      .all(after, max, ...params, PAGE) as Row[];
    if (page.length === 0) return;
    after = Number(page[page.length - 1].rid);
    yield page;
  }
}

/** The comma-separated items of one JSON array. */
function* items(pages: Generator<Row[]>, map: (row: Row) => object | null): Generator<string> {
  let separator = "";
  for (const page of pages) {
    const chunk = page
      .map(map)
      .filter((item) => item !== null)
      .map((item) => JSON.stringify(item))
      .join(",");
    if (!chunk) continue;
    yield separator + chunk;
    separator = ",";
  }
}

const realAccounts = (userId: string): Map<string, Row> =>
  new Map(
    (openUserDb(userId).prepare("SELECT * FROM accounts WHERE is_demo = 0").all() as Row[]).map((row) => [
      String(row.id),
      row,
    ])
  );

export function* exportJson(userId: string, now = new Date()): Generator<string> {
  // Fixed at the start, so that rows added while streaming cannot refer to something not exported.
  const max = {
    accounts: lastRowid(userId, "accounts"),
    transactions: lastRowid(userId, "transactions"),
    planned: lastRowid(userId, "planned_transactions"),
    rules: lastRowid(userId, "rules"),
    categories: lastRowid(userId, "categories"),
    groups: lastRowid(userId, "category_groups"),
    ownAccounts: lastRowid(userId, "own_accounts"),
    memory: lastRowid(userId, "memory_notes"),
    recipes: lastRowid(userId, "recipes"),
    chats: lastRowid(userId, "chats"),
    messages: lastRowid(userId, "messages"),
    imports: lastRowid(userId, "import_drafts"),
    dashboardCharts: lastRowid(userId, "dashboard_charts"),
  };
  const accounts = realAccounts(userId);
  const transactionIds = new Set<string>();
  for (const page of rows(userId, "transactions", max.transactions)) {
    for (const row of page) if (accounts.has(String(row.account_id))) transactionIds.add(String(row.id));
  }
  const currency = getSetting<string>(userId, DISPLAY_CURRENCY_SETTING);
  const capital = getSetting(userId, CAPITAL_SETTING);
  const hasBusiness = getSetting<boolean>(userId, HAS_BUSINESS_SETTING);
  const hiddenRegular = getSetting<string[]>(userId, HIDDEN_REGULAR_SETTING) ?? [];
  const settings = {
    ...(isSupportedCurrency(currency) && { displayCurrency: currency }),
    ...(hiddenRegular.length > 0 && { hiddenRegular }),
    // Only a page the person changed; reading it drops blocks of charts that are gone.
    ...(getSetting(userId, LAYOUT_SETTING) !== null && { dashboardLayout: getLayout(userId) }),
    ...(typeof hasBusiness === "boolean" && { hasBusiness }),
    ...(capital !== null && { capital }),
  };

  const head = { format: EXPORT_FORMAT, version: EXPORT_VERSION, exportedAt: now.toISOString(), settings };
  yield `${JSON.stringify(head).slice(0, -1)},"accounts":[`;
  yield* items(rows(userId, "accounts", max.accounts, "is_demo = 0"), (row) => ({
    id: row.id,
    name: row.name,
    number: row.number,
    currency: row.currency,
    kind: row.kind,
    type: row.type,
    balance: row.balance,
    balanceDate: row.balance_date,
    sourceKey: row.source_key,
    importId: row.import_id,
    createdAt: row.created_at,
    // Only where set, so that a file without them still loads into the previous version.
    ...(row.updated_at !== null && { updatedAt: row.updated_at }),
    ...(row.installment_payments !== null && {
      installment: { payments: row.installment_payments, amount: row.installment_amount, balance: row.installment_balance },
    }),
  }));
  yield `],"transactions":[`;
  yield* items(rows(userId, "transactions", max.transactions), (row) =>
    accounts.has(String(row.account_id))
      ? {
          id: row.id,
          accountId: row.account_id,
          date: row.date,
          valueDate: row.value_date,
          seq: row.seq,
          description: row.description,
          merchant: row.merchant,
          counterparty: row.counterparty,
          counterpartyAccount: row.counterparty_account,
          amount: row.amount,
          balanceAfter: row.balance_after,
          category: row.category,
          manualCategory: row.manual_category,
          isInternal: row.is_internal === 1,
          refundOf: row.refund_of && transactionIds.has(String(row.refund_of)) ? row.refund_of : null,
          externalId: row.external_id,
          transferOf: row.transfer_of && transactionIds.has(String(row.transfer_of)) ? row.transfer_of : null,
          linkImportId: row.link_import_id,
          categoryBeforeLink: row.category_before_link,
          original: row.original ? (JSON.parse(String(row.original)) as object) : null,
          notTransfer: row.not_transfer === 1,
          merchantEdited: row.merchant_edited === 1,
          moneyBackCategory: (row.money_back_category as string | null) ?? null,
          moneyBack: (row.money_back as number | null) ?? null,
          source: row.source,
          importId: row.import_id,
          createdAt: row.created_at,
        }
      : null
  );
  yield `],"planned":[`;
  yield* items(rows(userId, "planned_transactions", max.planned), (row) =>
    accounts.has(String(row.account_id))
      ? {
          id: row.id,
          accountId: row.account_id,
          date: row.date,
          description: row.description,
          counterparty: row.counterparty,
          amount: row.amount,
          category: row.category,
          createdAt: row.created_at,
        }
      : null
  );
  yield `],"categories":[`;
  yield* items(rows(userId, "categories", max.categories, "is_demo = 0"), (row) => ({
    id: row.id,
    name: row.name,
    group: row.group_id,
    color: row.color,
    hidden: row.hidden === 1,
    replacedBy: row.replaced_by,
    removed: row.removed === 1,
    createdAt: row.created_at,
  }));
  yield `],"categoryGroups":[`;
  yield* items(rows(userId, "category_groups", max.groups, "is_demo = 0"), (row) => ({
    id: row.id,
    name: row.name,
    color: row.color,
    removed: row.removed === 1,
    createdAt: row.created_at,
  }));
  yield `],"rules":[`;
  yield* items(rows(userId, "rules", max.rules, "is_demo = 0 AND json_remove(actions, '$.label') != '{}'"), (row) => ({
    id: row.id,
    position: row.position,
    enabled: row.enabled === 1,
    conditions: JSON.parse(String(row.conditions)) as object,
    actions: withoutLabel(JSON.parse(String(row.actions)) as object),
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
  yield `],"ownAccounts":[`;
  yield* items(rows(userId, "own_accounts", max.ownAccounts, "is_demo = 0"), (row) => ({
    id: row.id,
    name: row.name,
    digits: row.digits,
    createdAt: row.created_at,
  }));
  yield `],"memory":[`;
  yield* items(rows(userId, "memory_notes", max.memory, "is_demo = 0"), (row) => ({
    id: row.id,
    text: row.text,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
  // What each confirmed import did, so that it can still be undone.
  yield `],"imports":[`;
  yield* items(rows(userId, "import_drafts", max.imports, "status != 'draft'"), (row) => {
    const record = JSON.parse(String(row.data)) as ImportRecord;
    return {
      id: row.id,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      confirmedAt: record.confirmedAt,
      files: record.files,
      accounts: record.accounts,
      added: record.added,
      skipped: record.skipped,
      accountsCreated: record.accountsCreated,
      anchors: record.anchors,
      stated: record.stated ?? [],
      repeated: record.repeated ?? [],
    };
  });
  yield `],"recipes":[`;
  yield* items(rows(userId, "recipes", max.recipes), (row) => ({
    id: row.id,
    fingerprint: row.fingerprint,
    name: row.name,
    code: row.code,
    answers: row.answers ?? undefined,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  }));
  // Deleted charts stay behind.
  yield `],"dashboardCharts":[`;
  yield* items(rows(userId, "dashboard_charts", max.dashboardCharts, "deleted_at IS NULL"), (row) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    definition: JSON.parse(String(row.definition)) as object,
    basedOn: row.based_on,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
  yield `],"chats":[`;
  let separator = "";
  for (const page of rows(userId, "chats", max.chats)) {
    for (const chat of page) {
      const { id, title, created_at: createdAt, updated_at: updatedAt } = chat;
      yield `${separator}${JSON.stringify({ id, title, createdAt, updatedAt }).slice(0, -1)},"messages":[`;
      yield* items(rows(userId, "messages", max.messages, "chat_id = ?", String(id)), (row) => ({
        id: row.id,
        role: row.role,
        content: row.content,
        createdAt: row.created_at,
      }));
      yield "]}";
      separator = ",";
    }
  }
  yield "]}";
}

const FORMULA_START = /^[\s\u0000]*[=+\-@＝＋－＠]|^[\t\r\n]/;

/**
 * A text cell that a spreadsheet will not run as a formula. Excel may split the line on the other
 * separator (it follows the computer's region), so text after one is defused too.
 */
const textCell = (value: unknown, separator: ";" | ","): string => {
  let text = String(value ?? "").replaceAll("\u0000", "");
  const breaks = separator === ";" ? /([,\t\r\n])(?=[ ]*[=+\-@＝＋－＠])/g : /([;\t\r\n])(?=[ ]*[=+\-@＝＋－＠])/g;
  text = text.replace(breaks, "$1'");
  if (FORMULA_START.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
};

const COLUMNS = ["date", "account", "amount", "currency", "category", "merchant", "description", "counterparty", "valueDate", "internal"];

/** UTF-8 with a BOM (Excel then reads Cyrillic); Ukrainian Excel expects ";" and a decimal comma. */
export function* exportCsv(userId: string, lang: Lang): Generator<string> {
  // Excel in Ukraine and Poland expects semicolons and decimal commas.
  const separator = lang === "en" ? "," : ";";
  const cell = (value: unknown) => textCell(value, separator);
  const accounts = realAccounts(userId);
  const resolver = loadResolver(userId);
  const max = lastRowid(userId, "transactions");

  yield `\uFEFF${COLUMNS.map((column) => cell(translate(lang, `settings.csv.${column}`))).join(separator)}\r\n`;
  let after: [string, number, number] = ["", 0, 0];
  for (;;) {
    const page = openUserDb(userId)
      .prepare(
        `SELECT rowid AS rid, * FROM transactions WHERE rowid <= ? AND (date, seq, rowid) > (?, ?, ?)
         ORDER BY date, seq, rowid LIMIT ?`
      )
      .all(max, ...after, PAGE) as Row[];
    if (page.length === 0) return;
    const last = page[page.length - 1];
    after = [String(last.date), Number(last.seq), Number(last.rid)];

    const lines = page.flatMap((row) => {
      const account = accounts.get(String(row.account_id));
      if (!account) return [];
      const resolved = resolver.resolve(fromStored(row as unknown as StoredRowColumns, account as { currency: string; kind: string }));
      const { merchant } = resolved;
      // A split payment is a line per part.
      return (resolved.split ?? [{ ...resolved, amount: Number(row.amount) }]).map((part) => {
        const amount = part.amount.toFixed(2);
        return [
          row.date,
          cell(account.name),
          lang === "en" ? amount : amount.replace(".", ","),
          cell(account.currency),
          cell(resolver.catalog.customName(part.category) ?? translate(lang, `category.${part.category}`)),
          cell(merchant),
          cell(row.description),
          cell(row.counterparty),
          row.value_date ?? row.date,
          cell(translate(lang, part.isInternal ? "settings.csv.yes" : "settings.csv.no")),
        ].join(separator);
      });
    });
    if (lines.length) yield `${lines.join("\r\n")}\r\n`;
  }
}

/** Sends a generator as a download without building the whole file in memory. */
export const download = (chunks: Generator<string>, filename: string, type: string): Response => {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = chunks.next();
      if (next.done) controller.close();
      else controller.enqueue(encoder.encode(next.value));
    },
  });
  return new Response(body, {
    headers: {
      "content-type": `${type}; charset=utf-8`,
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
};
