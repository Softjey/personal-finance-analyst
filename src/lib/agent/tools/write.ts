/**
 * Everything that changes data. Every tool takes lists, is all or nothing, can preview with
 * `dry_run` (the same code, rolled back) and is recorded in the change history.
 */
import { z } from "zod";
import { openUserDb } from "@/lib/db";
import { getDataset, DISPLAY_CURRENCY_SETTING } from "@/lib/dataset";
import { setSetting } from "@/lib/dataset/store";
import {
  addAccount,
  addPlanned,
  addTransaction,
  deleteAccount,
  deletePlanned,
  deleteRule,
  deleteTransactions,
  saveRules,
  setCategory,
  setInternal,
  updateAccount,
  updatePlanned,
  updateTransaction,
  LIMITS,
} from "@/lib/dataset/edit";
import { accountPatch, category, date, newAccount, newTransaction, plannedFields } from "@/lib/dataset/schemas";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { listChanges, recordChange, undoChange, undoDeletes, HISTORY_DAYS, type Recorded } from "@/lib/history";
import { runSql } from "../query/runner";
import { buildTables } from "../query/tables";
import type { AgentTool, ToolContext } from "../types";
import { tool, ToolError } from "./tool";

const MAX_ITEMS = 500;
const id = z.string().min(1).max(100);
const idList = z.array(id).min(1).max(5000);
const idsOrAll = z.union([idList, z.literal("all")]);

/** Which rows a change means: listed ids, or the ids a query selects, or all of them. */
const selector = z
  .strictObject({
    ids: idList.optional(),
    sql: z.string().max(10_000).optional().describe("SELECT whose first column is a transaction id (tables as in query)."),
    all: z.boolean().optional().describe("Required when the selection is every transaction."),
  })
  .refine((value) => (value.ids ? 1 : 0) + (value.sql ? 1 : 0) <= 1, "Give ids or sql, not both")
  .refine((value) => value.ids || value.sql || value.all, "Give ids, sql or all: true");

type Selector = z.infer<typeof selector>;

const resolve = async (userId: string, { ids, sql, all }: Selector): Promise<string[]> => {
  const stored = new Set(
    (openUserDb(userId).prepare("SELECT id FROM transactions").all() as { id: string }[]).map((row) => row.id)
  );
  let chosen: string[];
  if (ids) chosen = ids;
  else if (sql) {
    const [result] = await runSql(userId, async () => (await buildTables(userId)).tables, [sql], {
      maxRows: LIMITS.transactions,
      outputChars: 20_000_000,
    });
    if ("error" in result) throw new ToolError("bad_query", result.error);
    if (result.truncated) throw new ToolError("bad_query", "The selection is too large.");
    chosen = result.rows.map((row) => String(row[0]));
  } else chosen = [...stored];
  const found = [...new Set(chosen)].filter((item) => stored.has(item));
  if (!found.length) throw new ToolError("nothing_selected", "No stored transaction matches.");
  if (!all && found.length === stored.size && stored.size > 1) {
    throw new ToolError("matches_everything", `This selects all ${stored.size} transactions. Pass all: true if that is meant.`);
  }
  return found;
};

/** The answer of every change. */
const report = (dryRun: boolean | undefined, recorded: Recorded<object>) => ({
  ok: true,
  ...(dryRun ? { dry_run: true } : { change_id: recorded.changeId }),
  counts: recorded.counts,
  sample: recorded.sample,
  ...recorded.result,
});

const change = (ctx: ToolContext, action: string, dryRun: boolean | undefined, work: () => object) =>
  report(dryRun, recordChange(ctx.userId, { source: ctx.source, action, dryRun }, work));

/* ---------- Transactions ---------- */

const set = z
  .strictObject({
    category: category.optional(),
    merchant: z.string().trim().min(1).max(300).optional(),
    description: z.string().trim().min(1).max(300).optional(),
    date: date.optional(),
    amount: z.number().min(-1e12).max(1e12).optional().describe("In the account currency; negative is money out."),
    accountId: id.optional().describe("Move to this account."),
    internal: z.boolean().optional().describe("true: a transfer between own accounts. false also unlinks."),
    transferWith: id.optional().describe("Link one row with this one as two sides of a transfer."),
    refundOf: id.nullable().optional().describe("Purchase this row refunds; null unlinks."),
  })
  .refine((value) => Object.keys(value).length > 0, "Nothing to set");

const transactionsInput = z.strictObject({
  create: z.array(newTransaction).max(MAX_ITEMS).optional(),
  update: z.array(z.strictObject({ select: selector, set })).max(20).optional(),
  dry_run: z.boolean().optional(),
});

interface Stored {
  id: string;
  account_id: string;
  amount: number;
  transfer_of: string | null;
}

const rowOf = (userId: string, rowId: string): Stored => {
  const row = openUserDb(userId).prepare("SELECT id, account_id, amount, transfer_of FROM transactions WHERE id = ?").get(rowId) as
    | Stored
    | undefined;
  if (!row) throw new ToolError("not_found", `There is no transaction ${rowId}.`);
  return row;
};

const unlink = (userId: string, ids: string[]): void => {
  const db = openUserDb(userId);
  const partner = db.prepare("SELECT transfer_of FROM transactions WHERE id = ?");
  const all = new Set(ids);
  for (const item of ids) {
    const other = (partner.get(item) as { transfer_of: string | null } | undefined)?.transfer_of;
    if (other && partner.get(other)) all.add(other);
  }
  setInternal(userId, [...all], false);
  const clear = db.prepare("UPDATE transactions SET transfer_of = NULL, link_import_id = NULL, category_before_link = NULL WHERE id = ?");
  for (const item of all) clear.run(item);
};

const link = (userId: string, first: string, second: string): void => {
  const a = rowOf(userId, first);
  const b = rowOf(userId, second);
  if (a.account_id === b.account_id) throw new ToolError("same_account", "Both rows are on the same account.");
  setInternal(userId, [a.id, b.id], true);
  const update = openUserDb(userId).prepare("UPDATE transactions SET transfer_of = ? WHERE id = ?");
  update.run(b.id, a.id);
  update.run(a.id, b.id);
};

const applyUpdate = (userId: string, ids: string[], values: z.infer<typeof set>): void => {
  const { category: chosen, internal, transferWith, refundOf, ...fields } = values;
  if (Object.keys(fields).length) for (const item of ids) updateTransaction(userId, item, fields);
  if (chosen) setCategory(userId, ids, chosen);
  if (internal === true) setInternal(userId, ids, true);
  if (internal === false) unlink(userId, ids);
  if (transferWith) {
    if (ids.length !== 1) throw new ToolError("one_row", "transferWith links exactly one selected row.");
    link(userId, ids[0], transferWith);
  }
  if (refundOf !== undefined) {
    if (refundOf !== null) {
      if (ids.length !== 1) throw new ToolError("one_row", "refundOf applies to one selected row.");
      if (rowOf(userId, refundOf).amount >= 0 || rowOf(userId, ids[0]).amount <= 0) {
        throw new ToolError("not_a_refund", "A refund is money in that reverses a purchase (money out).");
      }
    }
    const update = openUserDb(userId).prepare("UPDATE transactions SET refund_of = ? WHERE id = ?");
    for (const item of ids) update.run(refundOf, item);
  }
};

const saveTransactions = tool({
  name: "save_transactions",
  description:
    "Create or change transactions in bulk: category, names, date, amount, account, transfers, refunds. Select rows by ids or with SQL. All or nothing; dry_run previews.",
  scope: "write",
  input: transactionsInput,
  async run(ctx, { create = [], update = [], dry_run }) {
    if (!create.length && !update.length) throw new ToolError("empty", "Give create or update.");
    const selections: string[][] = [];
    for (const item of update) selections.push(await resolve(ctx.userId, item.select));
    return change(ctx, "save_transactions", dry_run, () => {
      const created = create.map((item) => addTransaction(ctx.userId, item));
      update.forEach((item, index) => applyUpdate(ctx.userId, selections[index], item.set));
      return create.length ? { created_ids: created.slice(0, 100) } : {};
    });
  },
});

/* ---------- Everything else ---------- */

const saveInput = z.strictObject({
  accounts: z
    .array(z.union([accountPatch.extend({ id }), newAccount]))
    .max(100)
    .optional()
    .describe("With id: change. Without: a new one (name, currency, type)."),
  planned: z
    .array(z.union([plannedFields.partial().extend({ id }), plannedFields.extend({ clearDemo: z.boolean().optional() })]))
    .max(MAX_ITEMS)
    .optional()
    .describe("Expected future payments, amount in the account currency."),
  rules: z
    .array(z.strictObject({ contains: z.string().trim().min(2).max(100), category }))
    .max(100)
    .optional()
    .describe("Rows containing the text get the category, past and future."),
  chats: z.array(z.strictObject({ id, title: z.string().trim().min(1).max(60) })).max(100).optional(),
  settings: z.strictObject({ displayCurrency: z.enum(SUPPORTED_CURRENCIES).optional() }).optional(),
  dry_run: z.boolean().optional(),
});

const save = tool({
  name: "save",
  description:
    "Create or change accounts (a balance too), planned payments, category rules, chat titles and settings, any mix in one all-or-nothing call. Nothing is deleted.",
  scope: "write",
  input: saveInput,
  async run(ctx, { accounts = [], planned = [], rules = [], chats = [], settings = {}, dry_run }) {
    const { userId } = ctx;
    // Balances depend on the date they are for, so read the data once before writing.
    await getDataset(userId);
    return change(ctx, "save", dry_run, () => {
      const created: Record<string, string>[] = [];
      for (const item of accounts) {
        if ("id" in item) {
          const { id: accountId, ...patch } = item;
          updateAccount(userId, accountId, patch);
        } else created.push({ account: item.name, id: addAccount(userId, item) });
      }
      for (const item of planned) {
        if ("id" in item) {
          const { id: plannedId, ...patch } = item;
          updatePlanned(userId, plannedId, patch);
        } else {
          const { clearDemo, ...fields } = item;
          created.push({ planned: fields.description, id: addPlanned(userId, [fields], clearDemo)[0] });
        }
      }
      for (const rule of rules) saveRules(userId, [rule.contains], rule.category);
      for (const chat of chats) {
        if (!openUserDb(userId).prepare("UPDATE chats SET title = ? WHERE id = ?").run(chat.title, chat.id).changes) {
          throw new ToolError("not_found", `There is no chat ${chat.id}.`);
        }
      }
      if (settings.displayCurrency) setSetting(userId, DISPLAY_CURRENCY_SETTING, settings.displayCurrency);
      return created.length ? { created } : {};
    });
  },
});

/* ---------- Deleting ---------- */

const deleteInput = z.strictObject({
  transactions: selector.optional(),
  accounts: idList.optional().describe("With all their transactions."),
  planned: idsOrAll.optional(),
  rules: idsOrAll.optional(),
  chats: idsOrAll.optional(),
  everything: z.boolean().optional().describe("All accounts, transactions, planned payments, rules and chats."),
  dry_run: z.boolean().optional(),
});

const everyId = (userId: string, table: "accounts" | "planned_transactions" | "category_rules" | "chats"): string[] =>
  (openUserDb(userId).prepare(`SELECT id FROM ${table}`).all() as { id: string }[]).map((row) => row.id);

const deleteChats = (userId: string, ids: string[]): void => {
  const db = openUserDb(userId);
  const remove = db.prepare("DELETE FROM chats WHERE id = ?");
  const messages = db.prepare("DELETE FROM messages WHERE chat_id = ?");
  const forget = db.prepare("INSERT OR IGNORE INTO deleted_chats (id) VALUES (?)");
  for (const item of ids) {
    messages.run(item);
    if (!remove.run(item).changes) throw new ToolError("not_found", `There is no chat ${item}.`);
    forget.run(item);
  }
};

const deleteData = tool({
  name: "delete",
  description:
    `Delete transactions (by ids, SQL or all), accounts, planned payments, rules, chats, or everything. All or nothing; dry_run previews; undo_change brings it back for ${HISTORY_DAYS} days. Only when the user asks for it.`,
  scope: "full",
  destructive: true,
  needsConfirmation: () => true,
  input: deleteInput,
  async run(ctx, { transactions, accounts, planned, rules, chats, everything, dry_run }) {
    const { userId } = ctx;
    if (!transactions && !accounts && !planned && !rules && !chats && !everything) {
      throw new ToolError("empty", "Say what to delete.");
    }
    const selected = transactions && !everything ? await resolve(userId, transactions) : [];
    return change(ctx, everything ? "delete_everything" : "delete", dry_run, () => {
      if (selected.length) deleteTransactions(userId, selected);
      const listed = (wanted: string[] | "all" | undefined, table: Parameters<typeof everyId>[1]) =>
        everything || wanted === "all" ? everyId(userId, table) : (wanted ?? []);
      for (const item of listed(accounts, "accounts")) deleteAccount(userId, item);
      // Those of a deleted account are gone already.
      const left = new Set(everyId(userId, "planned_transactions"));
      for (const item of listed(planned, "planned_transactions")) if (left.has(item)) deletePlanned(userId, item);
      for (const item of listed(rules, "category_rules")) deleteRule(userId, item);
      const chatIds = listed(chats, "chats");
      if (chatIds.length) deleteChats(userId, chatIds);
      return {};
    });
  },
});

/* ---------- History ---------- */

const changes = tool({
  name: "list_changes",
  description: `Changes of the last ${HISTORY_DAYS} days that undo_change can take back, newest first.`,
  scope: "read",
  input: z.strictObject({ limit: z.number().int().min(1).max(100).optional() }),
  async run({ userId }, { limit = 20 }) {
    return {
      changes: listChanges(userId)
        .slice(0, limit)
        .map((item) => ({ ...item, createdAt: new Date(item.createdAt).toISOString(), undoneAt: item.undoneAt && new Date(item.undoneAt).toISOString() })),
    };
  },
});

const undo = tool({
  name: "undo_change",
  description:
    "Take a change back. If later changes touched the same rows, nothing happens and they are named; undo those first, or pass skip_conflicts to undo the rest.",
  scope: "write",
  destructive: true,
  needsConfirmation: (ctx, { change_id }) => undoDeletes(ctx.userId, change_id),
  input: z.strictObject({ change_id: id, skip_conflicts: z.boolean().optional(), dry_run: z.boolean().optional() }),
  async run(ctx, { change_id, skip_conflicts, dry_run }) {
    if (!ctx.scopes.has("full") && undoDeletes(ctx.userId, change_id)) {
      throw new ToolError("needs_full", "Undoing this deletes rows. The user has to allow full control for this connection.");
    }
    const result = undoChange(ctx.userId, change_id, { source: ctx.source, skipConflicts: skip_conflicts, dryRun: dry_run });
    return dry_run && result.ok ? { ...result, changeId: undefined, dry_run: true } : result;
  },
});

export const writeTools: AgentTool<unknown>[] = [saveTransactions, save, deleteData, changes, undo];
