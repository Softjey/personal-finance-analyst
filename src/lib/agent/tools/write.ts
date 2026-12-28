/**
 * Everything that changes data. Every tool takes lists, is all or nothing, can preview with
 * `dry_run` (the same code, rolled back) and is recorded in the change history.
 */
import { z } from "zod";
import { openUserDb } from "@/lib/db";
import { getDataset, DISPLAY_CURRENCY_SETTING } from "@/lib/dataset";
import { setSetting } from "@/lib/dataset/store";
import { getUserFx } from "@/lib/dataset/user-fx";
import {
  addAccount,
  addPlanned,
  addTransaction,
  deleteAccount,
  deletePlanned,
  deleteTransactions,
  setMoneyBack,
  setCategory,
  setInternal,
  updateAccount,
  updatePlanned,
  updateTransaction,
  LIMITS,
} from "@/lib/dataset/edit";
import { accountPatch, date, newAccount, newTransaction, plannedFields } from "@/lib/dataset/schemas";
import {
  addMemory,
  categoryInputSchema,
  categoryPatchSchema,
  categoryRemovalSchema,
  createCategories,
  createGroups,
  createOwnAccounts,
  createRules,
  listRules,
  deleteCategories,
  deleteGroups,
  deleteMemory,
  deleteOwnAccounts,
  deleteRules,
  groupInputSchema,
  groupPatchSchema,
  loadCatalog,
  notePatchSchema,
  noteTextSchema,
  ownAccountInputSchema,
  ownAccountPatchSchema,
  PERSONAL_LIMITS,
  reorderRules,
  ruleInputSchema,
  type RuleInput,
  rulePatchSchema,
  updateCategories,
  updateGroups,
  updateMemory,
  updateOwnAccounts,
  updateRules,
} from "@/lib/personal";
import type { TransactionCategory } from "@/types/bank";
import { previewRule, type RulePreview } from "@/lib/personal/preview";
import { storedId } from "@/lib/personal/split";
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

const categoryRef = z.string().trim().min(1).max(64).describe("Category name or id.");

/** A stored category id for what the caller calls it. */
const categoryId = (userId: string, ref: string): TransactionCategory => {
  const catalog = loadCatalog(userId);
  const found = catalog.find(ref);
  if (found) return found as TransactionCategory;
  const known = catalog.categories.filter((item) => !item.removed && !item.hidden).map((item) => item.name ?? item.id);
  throw new ToolError("unknown_category", `There is no category "${ref}". Known: ${known.join(", ")}.`);
};

const groupId = (userId: string, ref: string): string => {
  const wanted = ref.trim().toLowerCase();
  const found = loadCatalog(userId).groups.find((item) => item.id.toLowerCase() === wanted || item.name?.toLowerCase() === wanted);
  return found?.id ?? ref;
};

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
  if (ids) chosen = ids.map(storedId);
  else if (sql) {
    const [result] = await runSql(userId, async () => (await buildTables(userId)).tables, [sql], {
      maxRows: LIMITS.transactions,
      outputChars: 20_000_000,
    });
    if ("error" in result) throw new ToolError("bad_query", result.error);
    if (result.truncated) throw new ToolError("bad_query", "The selection is too large.");
    chosen = result.rows.map((row) => storedId(String(row[0])));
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
    category: categoryRef.optional(),
    merchant: z.string().trim().min(1).max(300).optional(),
    description: z.string().trim().min(1).max(300).optional(),
    date: date.optional(),
    amount: z.number().min(-1e12).max(1e12).optional().describe("In the account currency; negative is money out."),
    accountId: id.optional().describe("Move to this account."),
    internal: z.boolean().optional().describe("true: a transfer between own accounts. false also unlinks."),
    transferWith: id.optional().describe("Link one row with this one as two sides of a transfer."),
    refundOf: id.nullable().optional().describe("Purchase this row refunds; null unlinks."),
    moneyBackCategory: categoryRef.nullable().optional().describe("Money paid back that lowers this category."),
    moneyBackAmount: z.number().min(0.01).max(1e12).nullable().optional().describe("How much of the row is money back."),
  })
  .refine((value) => Object.keys(value).length > 0, "Nothing to set");

const selectionText = "{ids: [...]} or {sql: a SELECT of transaction ids} or {all: true}";
const transactionsListed = z.object({
  create: z
    .array(z.looseObject({}))
    .optional()
    .describe("{accountId, date, amount (negative = money out), description, category?}"),
  update: z
    .array(z.object({ select: z.looseObject({}), set: z.looseObject({}) }))
    .optional()
    .describe(
      `select: ${selectionText}. set any of: category, merchant, description, date, amount, accountId (move), internal (own transfer; false unlinks), transferWith (id of the other side), refundOf (purchase id or null), moneyBackCategory (money paid back lowers that category), moneyBackAmount (when only part is).`
    ),
  dry_run: z.boolean().optional(),
});

const transactionsInput = z.strictObject({
  create: z.array(newTransaction.extend({ category: categoryRef.optional() })).max(MAX_ITEMS).optional(),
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
  const row = openUserDb(userId)
    .prepare("SELECT id, account_id, amount, transfer_of FROM transactions WHERE id = ?")
    .get(storedId(rowId)) as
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
  const { category: chosen, internal, transferWith, refundOf, moneyBackCategory, moneyBackAmount, ...fields } = values;
  if (Object.keys(fields).length) for (const item of ids) updateTransaction(userId, item, fields);
  if (chosen) setCategory(userId, ids, categoryId(userId, chosen));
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
    for (const item of ids) update.run(refundOf === null ? null : storedId(refundOf), item);
    const clear = openUserDb(userId).prepare("UPDATE transactions SET money_back_category = NULL WHERE id = ?");
    if (refundOf !== null) for (const item of ids) clear.run(item);
  }
  if (moneyBackCategory !== undefined) {
    for (const item of ids) {
      setMoneyBack(userId, item, moneyBackCategory === null ? null : { category: categoryId(userId, moneyBackCategory) });
    }
  }
  if (moneyBackAmount !== undefined) {
    const update = openUserDb(userId).prepare("UPDATE transactions SET money_back = ? WHERE id = ?");
    for (const item of ids) update.run(moneyBackAmount, item);
  }
};

const saveTransactions = tool({
  name: "save_transactions",
  description:
    "Create or change transactions in bulk, all or nothing; dry_run previews. Only for specific rows the user means: for all of a shop or kind, now and later, create a rule with `save` instead.",
  input: transactionsInput,
  listed: transactionsListed,
  async run(ctx, { create = [], update = [], dry_run }) {
    if (!create.length && !update.length) throw new ToolError("empty", "Give create or update.");
    const selections: string[][] = [];
    for (const item of update) selections.push(await resolve(ctx.userId, item.select));
    return change(ctx, "save_transactions", dry_run, () => {
      const created = create.map(({ category, ...item }) =>
        addTransaction(ctx.userId, { ...item, category: category === undefined ? undefined : categoryId(ctx.userId, category) })
      );
      update.forEach((item, index) => applyUpdate(ctx.userId, selections[index], item.set));
      return create.length ? { created_ids: created.slice(0, 100) } : {};
    });
  },
});

/* ---------- Everything else ---------- */

const many = <T extends z.ZodType>(item: T) => z.array(item).max(MAX_ITEMS).optional();

const plannedItem = plannedFields.extend({ category: categoryRef.optional() });

const saveInput = z.strictObject({
  accounts: z
    .array(z.union([accountPatch.extend({ id }), newAccount.extend({ type: newAccount.shape.type.default("bank") })]))
    .max(100)
    .optional()
    .describe("With id: change. Without: a new one (name, currency)."),
  planned: many(z.union([plannedItem.partial().extend({ id }), plannedItem.extend({ clearDemo: z.boolean().optional() })])).describe(
    "Expected future payments, amount in the account currency."
  ),
  rules: z.strictObject({ create: many(ruleInputSchema), update: many(rulePatchSchema), order: idList.optional() }).optional(),
  categories: z.strictObject({ create: many(categoryInputSchema), update: many(categoryPatchSchema) }).optional(),
  groups: z.strictObject({ create: many(groupInputSchema), update: many(groupPatchSchema) }).optional().describe("Groups of categories."),
  own_accounts: z
    .strictObject({ create: many(ownAccountInputSchema), update: many(ownAccountPatchSchema) })
    .optional()
    .describe("The user's accounts that are not imported, so transfers to them are recognised."),
  memory: z
    .strictObject({ add: many(noteTextSchema), update: many(notePatchSchema) })
    .optional()
    .describe("Short notes in the user's words that every assistant reads first. Only what the user told you."),
  chats: z.array(z.strictObject({ id, title: z.string().trim().min(1).max(60) })).max(100).optional(),
  settings: z.strictObject({ displayCurrency: z.enum(SUPPORTED_CURRENCIES).optional() }).optional(),
  dry_run: z.boolean().optional(),
});

const items = z.array(z.looseObject({})).optional();
const section = (fields: string) => z.looseObject({ create: items, update: items }).optional().describe(fields);

const saveListed = z.object({
  accounts: items.describe("{name, currency, type?: bank|cash|investment|debt|deposit, kind?: Personal|Business, balance?, installment?: {payments, amount}}; to change: id and any of these, balanceDate?. installment is for a debt paid in parts: payments still left and the size of each; balance is what is left to pay; null removes it."),
  planned: items.describe("Expected payments: {accountId, date, amount, description, category?}; to change: id and any of these."),
  rules: z
    .looseObject({ create: items, update: items, order: z.array(z.string()).optional() })
    .optional()
    .describe(
      "Applied on read, past rows too; order is priority, the first match wins each thing. {conditions, actions, enabled?}; update adds id; order: rule ids, first first. conditions (all hold): text|merchant|description|counterparty|counterpartyAccount: string[] (any item); accountId, accountKind Personal|Business, currency, direction in|out, amountMin, amountMax, dateFrom, dateTo, dayOfMonth: number[], wholeWords, anywhere; except: [conditions] (any one stops the rule). actions: category, merchant (clean name), transferAccountId (own account; a debt account: the whole payment is that person's debt), notTransfer, split: 2+ parts adding up to the whole, each {percent | amount | rest: true, category | debtAccountId (account id or person's name)} (percents total 100; amounts plus at most one rest), exclude (from analytics), note."
    ),
  categories: section("create {name, group?, color?} (no color: one unlike its neighbours); update {id, name?, group?, color?, hidden?, replacedBy?}."),
  groups: section("Category groups. create {name, color?, categories?}; update {id, name?, color?, categories?} (categories: the exact members)."),
  own_accounts: section("Accounts not imported, so transfers to them are recognised. {name, digits}; update adds id."),
  memory: z
    .looseObject({ add: z.array(z.string()).optional(), update: items })
    .optional()
    .describe("Notes every assistant reads first, only what the user told you. add: texts; update: {id, text}."),
  chats: items.describe("{id, title}"),
  settings: z.looseObject({}).optional().describe("{displayCurrency}"),
  dry_run: z.boolean().optional(),
});

interface RuleEffect {
  id: string;
  /** Stored operations it matches; new ones that match follow it too. */
  matches_now: number;
  changes_now: number;
  /** Matched rows that keep a category set by hand. */
  kept_by_hand: number;
  /** Matched rows too small or otherwise unfit for the split, left to lower rules. */
  split_does_not_fit?: number;
  /** Other rules that set something else on the same rows, and who decides them. */
  overlaps?: { rule_id: string; operations: number; decided_by: "this_rule" | "other_rule" }[];
}

const effectOf = (ruleId: string, { matched, changed, manual, splitSkipped, conflicts }: RulePreview): RuleEffect => ({
  id: ruleId,
  matches_now: matched,
  changes_now: changed,
  kept_by_hand: manual,
  ...(splitSkipped ? { split_does_not_fit: splitSkipped } : {}),
  ...(conflicts.length
    ? {
        overlaps: conflicts.map((conflict) => ({
          rule_id: conflict.ruleId,
          operations: conflict.count,
          decided_by: conflict.wins === "this" ? ("this_rule" as const) : ("other_rule" as const),
        })),
      }
    : {}),
});

/** The id of the person's debt account called so, or what was given. */
const debtId = (userId: string, ref: string): string => {
  const debts = openUserDb(userId).prepare("SELECT id, name FROM accounts WHERE type = 'debt'").all() as { id: string; name: string }[];
  const wanted = ref.trim().toLowerCase();
  const found = debts.find((item) => item.id === ref) ?? debts.find((item) => item.name.toLowerCase() === wanted);
  if (found) return found.id;
  throw new ToolError(
    "unknown_debt",
    `There is no debt account "${ref}". Known: ${debts.map((item) => item.name).join(", ") || "none"}. Create one with save accounts: {name, currency, type: "debt"}.`
  );
};

/** Names of categories and groups become ids; then the personal model checks and stores. */
const savePersonal = (userId: string, input: z.infer<typeof saveInput>): { created: Record<string, string>[]; effects: RuleEffect[] } => {
  const { rules, categories, groups, own_accounts: own, memory } = input;
  const created: Record<string, string>[] = [];
  const note = (kind: string, ids: string[]) => ids.forEach((item) => created.push({ [kind]: item }));
  const members = <T extends { categories?: string[] }>(item: T): T =>
    item.categories ? { ...item, categories: item.categories.map((ref) => categoryId(userId, ref)) } : item;
  // New groups first and their members after, so a group can take a category made in the same call.
  const newGroups = groups?.create ?? [];
  const groupIds = newGroups.length ? createGroups(userId, newGroups.map((item) => ({ name: item.name, color: item.color }))) : [];
  note("group", groupIds);
  const grouped = <T extends { group?: string | null }>(item: T): T =>
    item.group ? { ...item, group: groupId(userId, item.group) } : item;
  if (categories?.create) note("category", createCategories(userId, categories.create.map(grouped)));
  if (categories?.update) {
    updateCategories(
      userId,
      categories.update.map((item) => ({
        ...grouped(item),
        id: categoryId(userId, item.id),
        ...(item.replacedBy ? { replacedBy: categoryId(userId, item.replacedBy) } : {}),
      }))
    );
  }
  const joined = newGroups.flatMap((item, at) => (item.categories ? [{ id: groupIds[at], categories: item.categories }] : []));
  const changedGroups = [...joined, ...(groups?.update ?? []).map((item) => ({ ...item, id: groupId(userId, item.id) }))];
  if (changedGroups.length) updateGroups(userId, changedGroups.map(members));
  if (own?.create) note("own_account", createOwnAccounts(userId, own.create));
  if (own?.update) updateOwnAccounts(userId, own.update);
  const targeted = <T extends { actions?: RuleInput["actions"] }>(item: T): T => {
    const { actions } = item;
    if (!actions) return item;
    return {
      ...item,
      actions: {
        ...actions,
        ...(actions.category ? { category: categoryId(userId, actions.category) } : {}),
        ...(actions.split
          ? {
              split: actions.split.map((part) => ({
                ...part,
                ...(part.category ? { category: categoryId(userId, part.category) } : {}),
                ...(part.debtAccountId ? { debtAccountId: debtId(userId, part.debtAccountId) } : {}),
              })),
            }
          : {}),
      },
    };
  };
  // Counted before saving: what each rule changes compared with how things stand.
  const effects: RuleEffect[] = [];
  if (rules?.create) {
    const inputs = rules.create.map(targeted);
    const previews = inputs.map((rule) => previewRule(userId, rule, { limit: 0 }));
    const { ids } = createRules(userId, inputs, { createdBy: "agent" });
    note("rule", ids);
    previews.forEach((preview, at) => effects.push(effectOf(ids[at], preview)));
  }
  if (rules?.update) {
    const stored = new Map(listRules(userId).map((rule) => [rule.id, rule]));
    for (const patch of rules.update.map(targeted)) {
      const rule = stored.get(patch.id);
      const next = rule && { conditions: patch.conditions ?? rule.conditions, actions: patch.actions ?? rule.actions };
      if (next && (patch.enabled ?? rule.enabled)) effects.push(effectOf(patch.id, previewRule(userId, next, { ruleId: patch.id, limit: 0 })));
    }
    updateRules(userId, rules.update.map(targeted));
  }
  if (rules?.order) reorderRules(userId, rules.order);
  if (memory?.add) note("note", addMemory(userId, memory.add, "agent"));
  if (memory?.update) updateMemory(userId, memory.update);
  return { created, effects };
};

const save = tool({
  name: "save",
  description:
    "Create or change everything but transactions, any mix, all or nothing; dry_run previews. Nothing is deleted. " +
    "A request about all of a shop or kind (\"all X into Y\") is a rule here, applied to past and future operations; tell the user the counts and that it can be switched off. " +
    "dry_run shows what a rule would change and which rules overlap, before saving.",
  input: saveInput,
  listed: saveListed,
  async run(ctx, input) {
    const { accounts = [], planned = [], chats = [], settings = {}, dry_run } = input;
    const { userId } = ctx;
    // Balances depend on the date they are for, so read the data once before writing.
    await getDataset(userId);
    // Rules move money into virtual accounts at past rates, which a stated balance has to account for.
    const fx = await getUserFx(userId);
    return change(ctx, "save", dry_run, () => {
      // Accounts first: a rule may name one made in the same call.
      const added: Record<string, string>[] = [];
      for (const item of accounts) {
        if ("id" in item) {
          const { id: accountId, ...patch } = item;
          updateAccount(userId, accountId, patch, fx);
        } else added.push({ account: item.name, id: addAccount(userId, item) });
      }
      const { created, effects } = savePersonal(userId, input);
      created.unshift(...added);
      for (const item of planned) {
        const category = item.category === undefined ? undefined : categoryId(userId, item.category);
        if ("id" in item) {
          const { id: plannedId, ...patch } = item;
          updatePlanned(userId, plannedId, { ...patch, category });
        } else {
          const { clearDemo, ...fields } = item;
          created.push({ planned: fields.description, id: addPlanned(userId, [{ ...fields, category }], clearDemo)[0] });
        }
      }
      for (const chat of chats) {
        if (!openUserDb(userId).prepare("UPDATE chats SET title = ? WHERE id = ?").run(chat.title, chat.id).changes) {
          throw new ToolError("not_found", `There is no chat ${chat.id}.`);
        }
      }
      if (settings.displayCurrency) setSetting(userId, DISPLAY_CURRENCY_SETTING, settings.displayCurrency);
      return {
        ...(created.length ? { created } : {}),
        ...(effects.length
          ? {
              rules_applied: effects,
              tell_user:
                "Say how many operations each rule applies to now and that new ones follow it. Switch off: save {rules: {update: [{id, enabled: false}]}}, or the app's Categories and rules page.",
            }
          : {}),
      };
    });
  },
});

/* ---------- Deleting ---------- */

const deleteInput = z.strictObject({
  transactions: selector.optional(),
  accounts: idList.optional().describe("With all their transactions."),
  planned: idsOrAll.optional(),
  rules: idsOrAll.optional(),
  categories: many(categoryRemovalSchema).describe("Their operations and rules move to moveTo; null: no category. Built-in ones are hidden."),
  groups: idList.optional(),
  own_accounts: idsOrAll.optional(),
  memory: idsOrAll.optional(),
  chats: idsOrAll.optional(),
  everything: z.boolean().optional().describe("All accounts, transactions, planned payments, rules, own categories, own accounts, notes and chats."),
  dry_run: z.boolean().optional(),
});

const some = z.union([z.array(z.string()), z.literal("all")]).optional();
const deleteListed = z.object({
  transactions: z.looseObject({}).optional().describe(selectionText),
  accounts: z.array(z.string()).optional().describe("With their transactions."),
  planned: some,
  rules: some,
  categories: z
    .array(z.looseObject({}))
    .optional()
    .describe("{id, moveTo: category | null}: operations and rules move there."),
  groups: z.array(z.string()).optional(),
  own_accounts: some,
  memory: some,
  chats: some,
  everything: z.boolean().optional().describe("All of the above."),
  dry_run: z.boolean().optional(),
});

const everyId = (userId: string, table: "accounts" | "planned_transactions" | "rules" | "own_accounts" | "memory_notes" | "chats"): string[] =>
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

const batches = (ids: string[]): string[][] =>
  Array.from({ length: Math.ceil(ids.length / PERSONAL_LIMITS.batch) }, (_, at) =>
    ids.slice(at * PERSONAL_LIMITS.batch, (at + 1) * PERSONAL_LIMITS.batch)
  );

const deleteData = tool({
  name: "delete",
  description:
    `Delete by ids (or "all"), all or nothing; dry_run previews; undo_change brings it back for ${HISTORY_DAYS} days. Only when the user asks.`,
  destructive: true,
  needsConfirmation: () => true,
  input: deleteInput,
  listed: deleteListed,
  async run(ctx, { transactions, accounts, planned, rules, categories, groups, own_accounts, memory, chats, everything, dry_run }) {
    const { userId } = ctx;
    if (![transactions, accounts, planned, rules, categories, groups, own_accounts, memory, chats, everything].some(Boolean)) {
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
      const ruleIds = listed(rules, "rules");
      for (const part of batches(ruleIds)) deleteRules(userId, part);
      const ownIds = listed(own_accounts, "own_accounts");
      for (const part of batches(ownIds)) deleteOwnAccounts(userId, part);
      const noteIds = listed(memory, "memory_notes");
      for (const part of batches(noteIds)) deleteMemory(userId, part);
      if (everything) openUserDb(userId).exec("DELETE FROM categories; DELETE FROM category_groups");
      else {
        if (categories?.length) {
          deleteCategories(
            userId,
            categories.map((item) => ({
              id: categoryId(userId, item.id),
              moveTo: item.moveTo === null ? null : categoryId(userId, item.moveTo),
            }))
          );
        }
        if (groups?.length) deleteGroups(userId, groups.map((item) => groupId(userId, item)));
      }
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
  readOnly: true,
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
  destructive: true,
  needsConfirmation: (ctx, { change_id }) => undoDeletes(ctx.userId, change_id),
  input: z.strictObject({ change_id: id, skip_conflicts: z.boolean().optional(), dry_run: z.boolean().optional() }),
  async run(ctx, { change_id, skip_conflicts, dry_run }) {
    const result = undoChange(ctx.userId, change_id, { source: ctx.source, skipConflicts: skip_conflicts, dryRun: dry_run });
    return dry_run && result.ok ? { ...result, changeId: undefined, dry_run: true } : result;
  },
});

export const writeTools: AgentTool<unknown>[] = [saveTransactions, save, deleteData, changes, undo];
