/**
 * The tables `query` sees: one user's data, built from the same row pipeline as the dashboard
 * (`buildView`), so that sums equal what the dashboard shows. `TABLES` is the only description of the
 * schema; `describe_data` returns it.
 */
import { format, getISOWeek, getISOWeekYear, getQuarter, parseISO } from "date-fns";
import { round2 } from "@/lib/currencies";
import { openUserDb } from "@/lib/db";
import { getDataset } from "@/lib/dataset";
import { rateDate } from "@/lib/fx";
import { listMemory, listOwnAccounts, listRules, loadCatalog, ruleStats, type Catalog } from "@/lib/personal";
import { buildView, convert, type View, type ViewFilters } from "@/lib/analytics/view";
import { daysBetween } from "@/lib/analytics/dashboard";
import { listChanges } from "@/lib/history";
import type { BankDataset, BankTransaction } from "@/types/bank";
import type { QueryTable } from "./runner";

type Column = [name: string, type: "TEXT" | "REAL" | "INTEGER", note?: string];

const MAX_DAILY_ROWS = 100_000;

export const TABLES: Record<string, { note: string; columns: Column[] }> = {
  transactions: {
    note: "Every bank row, plus planned ones with includePlanned. Money in is positive, money out negative.",
    columns: [
      ["id", "TEXT", "a split payment has one row per part: id, id#2…"],
      ["date", "TEXT", "yyyy-MM-dd"],
      ["week", "TEXT", "ISO week, 2026-W07"],
      ["month", "TEXT", "2026-02"],
      ["quarter", "TEXT", "2026-Q1"],
      ["year", "INTEGER"],
      ["account_id", "TEXT"],
      ["account", "TEXT"],
      ["account_type", "TEXT", "bank, cash, investment, debt or deposit"],
      ["account_kind", "TEXT"],
      ["merchant", "TEXT"],
      ["description", "TEXT"],
      ["counterparty", "TEXT"],
      ["currency", "TEXT", "of the account"],
      ["amount_original", "REAL", "in currency"],
      ["amount", "REAL", "in the result currency at the rate of the row's date (today's for planned rows); a bank row as it is"],
      [
        "counted",
        "REAL",
        "what the dashboard counts for this row in the result currency (refunds netted into purchases, own transfers and hidden accounts left out); NULL when it counts nothing. Use it for spending and income.",
      ],
      ["in_monthly_average", "INTEGER", "1: part of the monthly averages"],
      ["category", "TEXT", "name, as the person calls it"],
      ["category_group", "TEXT"],
      ["is_transfer", "INTEGER", "money moved between own accounts"],
      ["transfer_of", "TEXT", "id of the other side"],
      ["is_planned", "INTEGER"],
      ["refund_of", "TEXT", "id of the refunded purchase"],
      ["money_back_category", "TEXT", "category that money paid back lowers, without one purchase"],
      ["source", "TEXT", "import, manual, agent or demo"],
      ["import_id", "TEXT"],
      ["split_of", "TEXT", "for a part of a split payment: the id of the payment"],
    ],
  },
  accounts: {
    note: "All accounts.",
    columns: [
      ["id", "TEXT"],
      ["name", "TEXT"],
      ["type", "TEXT"],
      ["kind", "TEXT"],
      ["currency", "TEXT"],
      ["number", "TEXT", "last digits only"],
      ["balance", "REAL", "current, in currency"],
      ["balance_converted", "REAL", "in the result currency, at today's rate"],
      ["balance_known", "INTEGER", "0: counted from zero"],
      ["first_date", "TEXT"],
      ["last_date", "TEXT"],
      ["transactions", "INTEGER"],
      ["in_capital", "INTEGER", "counted in capital with these filters"],
      ["updated", "TEXT", "day of the last statement import, or of the last change by hand"],
      ["installment_payments", "INTEGER", "debt paid in parts: payments left"],
      ["installment_amount", "REAL", "size of each, in currency"],
    ],
  },
  daily_balances: {
    note: "Balance of each account at the end of each day, from its first row on.",
    columns: [
      ["date", "TEXT"],
      ["account_id", "TEXT"],
      ["account", "TEXT"],
      ["balance", "REAL", "in the account currency"],
      ["balance_converted", "REAL", "in the result currency, at that day's rate"],
    ],
  },
  months: {
    note: "The dashboard's months with their coverage; partial and empty months are not typical ones.",
    columns: [
      ["month", "TEXT"],
      ["status", "TEXT", "complete, partial or empty"],
      ["income", "REAL"],
      ["expense", "REAL"],
      ["net", "REAL"],
    ],
  },
  planned: {
    note: "Expected future payments.",
    columns: [
      ["id", "TEXT"],
      ["account_id", "TEXT"],
      ["date", "TEXT"],
      ["description", "TEXT"],
      ["amount", "REAL", "in the account currency"],
      ["category", "TEXT"],
    ],
  },
  groups: {
    note: "Groups of categories, empty ones too.",
    columns: [
      ["id", "TEXT"],
      ["name", "TEXT"],
      ["color", "TEXT"],
      ["built_in", "INTEGER"],
    ],
  },
  categories: {
    note: "Categories that exist.",
    columns: [["id", "TEXT"], ["name", "TEXT"], ["category_group", "TEXT"], ["hidden", "INTEGER"], ["built_in", "INTEGER"]],
  },
  rules: {
    note: "The person's rules, first match wins.",
    columns: [
      ["id", "TEXT"],
      ["position", "INTEGER"],
      ["enabled", "INTEGER"],
      ["conditions", "TEXT", "JSON"],
      ["actions", "TEXT", "JSON"],
      ["created_by", "TEXT"],
      ["matched", "INTEGER", "operations its conditions match"],
      ["applied", "INTEGER", "of them, where it takes effect"],
    ],
  },
  rule_overlaps: {
    note: "Rules that meet on the same operations and set different things: the winner is higher in the list.",
    columns: [["winner_id", "TEXT"], ["loser_id", "TEXT"], ["operations", "INTEGER"]],
  },
  own_accounts: { note: "Own accounts that are not imported.", columns: [["id", "TEXT"], ["name", "TEXT"], ["digits", "TEXT"]] },
  memory: { note: "Notes about the person's money: read them.", columns: [["id", "TEXT"], ["text", "TEXT"], ["created_by", "TEXT"]] },
  imports: {
    note: "Statement imports, newest first.",
    columns: [["id", "TEXT"], ["status", "TEXT", "draft, confirmed or undone"], ["files", "TEXT"], ["created_at", "TEXT"]],
  },
  chats: {
    note: "Chats of the app's built-in assistant.",
    columns: [["id", "TEXT"], ["title", "TEXT"], ["updated_at", "TEXT"], ["messages", "INTEGER"]],
  },
  changes: {
    note: "History of changes that undo_change can take back (30 days).",
    columns: [["id", "TEXT"], ["at", "TEXT"], ["source", "TEXT"], ["action", "TEXT"], ["counts", "TEXT"], ["undone_at", "TEXT"]],
  },
};

export const EXAMPLE_QUERIES = [
  "-- Spending per month and category, as the dashboard counts it\nSELECT month, category, ROUND(-SUM(counted), 2) AS spent FROM transactions WHERE counted < 0 GROUP BY 1, 2 ORDER BY 1, 3 DESC",
  "-- Compare two periods by merchant\nSELECT merchant, -SUM(counted) FILTER (WHERE quarter = '2026-Q3') AS q3, -SUM(counted) FILTER (WHERE quarter = '2026-Q4') AS q4 FROM transactions WHERE counted < 0 GROUP BY merchant ORDER BY q4 DESC LIMIT 20",
  "-- Money on all accounts at the end of each month\nSELECT substr(date, 1, 7) AS month, ROUND(SUM(balance_converted), 2) FROM daily_balances WHERE date IN (SELECT MAX(date) FROM daily_balances GROUP BY substr(date, 1, 7)) GROUP BY 1",
  "-- Find rows to change (then pass the ids, or this SELECT, to save_transactions or delete)\nSELECT id, date, account, merchant, amount_original FROM transactions WHERE merchant LIKE '%netflix%' ORDER BY date DESC",
];

interface Stored {
  id: string;
  transfer_of: string | null;
  source: string;
  import_id: string | null;
}

const isoWeek = (date: Date): string => `${getISOWeekYear(date)}-W${String(getISOWeek(date)).padStart(2, "0")}`;
const stamp = (time: number): string => new Date(time).toISOString().slice(0, 19).replace("T", " ");

/** A category or group as the person knows it. */
const named = (catalog: Catalog, id: string): string => catalog.customName(id) ?? id;

const transactionRows = (userId: string, data: BankDataset, view: View, includePlanned: boolean) => {
  const catalog = loadCatalog(userId);
  const stored = new Map(
    (openUserDb(userId).prepare("SELECT id, transfer_of, source, import_id FROM transactions").all() as unknown as Stored[]).map(
      (row) => [row.id, row]
    )
  );
  const types = new Map(data.accounts.map((account) => [account.id, account]));
  const counted = new Map(view.analyzed.map((row) => [row.id, row.amount]));
  const averaged = new Set(view.averaged.map((row) => row.id));
  const parts = new Map<string, [string, string, number]>();
  const partsOf = (day: string): [string, string, number] => {
    let found = parts.get(day);
    if (!found) {
      const date = parseISO(day);
      parts.set(day, (found = [isoWeek(date), `${date.getFullYear()}-Q${getQuarter(date)}`, date.getFullYear()]));
    }
    return found;
  };
  const rows = includePlanned ? data.transactions : data.transactions.filter((row) => !row.isPlanned);
  return rows.map((row: BankTransaction) => {
    const [week, quarter, year] = partsOf(row.bookingDateISO);
    const extra = stored.get(row.split?.of ?? row.id);
    const amount = row.currency === view.currency ? row.amount : convert(data, row.amount, row.currency, view.currency, rateDate(row));
    const value = counted.get(row.id);
    return [
      row.id,
      row.bookingDateISO,
      week,
      row.monthKey,
      quarter,
      year,
      row.accountId,
      row.accountAlias,
      types.get(row.accountId)?.type ?? "bank",
      row.accountKind,
      row.merchant,
      row.description,
      row.counterparty,
      row.currency,
      row.amount,
      round2(amount),
      value === undefined ? null : value,
      averaged.has(row.id) ? 1 : 0,
      named(catalog, row.category),
      named(catalog, row.categoryGroup ?? catalog.groupOf(row.category)),
      row.isInternalTransfer ? 1 : 0,
      extra?.transfer_of ?? null,
      row.isPlanned ? 1 : 0,
      row.refundOf ?? null,
      row.refundCategory ? named(catalog, row.refundCategory) : null,
      extra?.source ?? null,
      extra?.import_id ?? null,
      row.split?.of ?? null,
    ];
  });
};

/** End-of-day balances; the newest day of all data closes every account's line. */
const dailyRows = (data: BankDataset, view: View) => {
  const out: (string | number)[][] = [];
  const real = data.transactions.filter((row) => !row.isPlanned);
  const last = real.reduce((max, row) => (row.bookingDateISO > max ? row.bookingDateISO : max), "");
  for (const account of data.accounts) {
    if (!account.periodStart) continue;
    const atEnd = new Map<string, number>();
    for (const row of real) if (row.accountId === account.id) atEnd.set(row.bookingDateISO, row.balanceAfter);
    const end = account.exportDate && account.exportDate > last ? account.exportDate : last;
    let balance = account.startBalance;
    const day = parseISO(account.periodStart);
    for (let left = daysBetween(account.periodStart, end); left > 0 && out.length < MAX_DAILY_ROWS; left--) {
      const key = format(day, "yyyy-MM-dd");
      balance = atEnd.get(key) ?? balance;
      const converted = account.currency === view.currency ? balance : convert(data, balance, account.currency, view.currency, key);
      out.push([key, account.id, account.accountAlias, balance, round2(converted)]);
      day.setDate(day.getDate() + 1);
    }
  }
  return out;
};

export interface Snapshot {
  tables: QueryTable[];
  view: View;
  /** Set when a table had to be cut. */
  notes: string[];
}

export const buildTables = async (userId: string, filters: ViewFilters = {}): Promise<Snapshot> => {
  const data = await getDataset(userId);
  const view = buildView(data, filters);
  const db = openUserDb(userId);
  const all = <T>(sql: string): T[] => db.prepare(sql).all() as unknown as T[];
  const capital = new Set(view.accounts.map((account) => account.id));
  const daily = dailyRows(data, view);
  const catalog = loadCatalog(userId);

  const stats = ruleStats(userId);

  const rows: Record<keyof typeof TABLES, (string | number | null)[][]> = {
    transactions: transactionRows(userId, data, view, filters.includePlanned === true),
    accounts: data.accounts.map((account) => [
      account.id,
      account.accountAlias,
      account.type,
      account.kind,
      account.currency,
      account.accountNumber,
      account.currentBalance,
      round2(convert(data, account.currentBalance, account.currency, view.currency)),
      account.balanceUnknown ? 0 : 1,
      account.periodStart,
      account.exportDate,
      account.transactionCount,
      capital.has(account.id) ? 1 : 0,
      account.updatedAt === undefined ? null : stamp(account.updatedAt).slice(0, 10),
      account.installment?.payments ?? null,
      account.installment?.amount ?? null,
    ]),
    daily_balances: daily,
    months: view.months.map((month) => [month.month, month.status, round2(month.income), round2(month.expense), round2(month.net)]),
    planned: all<Record<string, string | number | null>>(
      "SELECT id, account_id, date, description, amount, category FROM planned_transactions ORDER BY date"
    ).map((row) => [
      row.id,
      row.account_id,
      row.date,
      row.description,
      row.amount,
      row.category === null ? null : named(catalog, String(row.category)),
    ]),
    groups: catalog.groups.map((item) => [item.id, named(catalog, item.id), item.color, item.builtIn ? 1 : 0]),
    categories: catalog.categories
      .filter((item) => !item.removed)
      .map((item) => [item.id, named(catalog, item.id), named(catalog, item.group), item.hidden ? 1 : 0, item.builtIn ? 1 : 0]),
    rules: listRules(userId).map((rule, position) => [
      rule.id,
      position + 1,
      rule.enabled ? 1 : 0,
      JSON.stringify(rule.conditions),
      JSON.stringify(rule.actions),
      rule.createdBy,
      stats[position].matched,
      stats[position].applied,
    ]),
    rule_overlaps: stats.flatMap((rule) => rule.beats.map((other) => [rule.ruleId, other.ruleId, other.count])),
    own_accounts: listOwnAccounts(userId).map((account) => [account.id, account.name, account.digits]),
    memory: listMemory(userId).map((item) => [item.id, item.text, item.createdBy]),
    imports: all<{ id: string; status: string; data: string; created_at: number }>(
      "SELECT id, status, data, created_at FROM import_drafts ORDER BY created_at DESC"
    ).map((row) => {
      const stored = JSON.parse(row.data) as { files?: string[]; sources?: { name: string }[] };
      const files = stored.files ?? stored.sources?.map((source) => source.name) ?? [];
      return [row.id, row.status, files.join(", "), stamp(row.created_at)];
    }),
    chats: all<{ id: string; title: string; updated_at: number; messages: number }>(
      "SELECT c.id, c.title, c.updated_at, COUNT(m.id) AS messages FROM chats c LEFT JOIN messages m ON m.chat_id = c.id GROUP BY c.id ORDER BY c.updated_at DESC"
    ).map((row) => [row.id, row.title, stamp(row.updated_at), row.messages]),
    changes: listChanges(userId).map((change) => [
      change.id,
      stamp(change.createdAt),
      change.source,
      change.action,
      JSON.stringify(change.counts),
      change.undoneAt === null ? null : stamp(change.undoneAt),
    ]),
  };

  return {
    view,
    notes: daily.length >= MAX_DAILY_ROWS ? ["daily_balances is cut: too many account days."] : [],
    tables: Object.entries(TABLES).map(([name, table]) => ({
      name,
      columns: table.columns.map(([column, type]) => [column, type] as QueryTable["columns"][number]),
      rows: rows[name],
    })),
  };
};
