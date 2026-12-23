/**
 * Small, reversible changes an agent may make. Nothing here deletes. Every result says what changed
 * and what the values were before, so the person or the agent can put them back.
 */
import { z } from "zod";
import { openUserDb } from "@/lib/db";
import { matchRule, prepareRules } from "@/lib/categorize";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { DISPLAY_CURRENCY_SETTING } from "@/lib/dataset";
import { getSetting, setSetting } from "@/lib/dataset/store";
import { addPlanned, effectiveState, saveRules, setCategory, setInternal } from "@/lib/dataset/edit";
import { category, ids, plannedFields } from "@/lib/dataset/schemas";
import type { Row, Snapshot } from "@/lib/dataset/undo";
import type { AgentTool } from "../types";

const MAX_ROWS = 200;
const rowIds = ids.max(MAX_ROWS);

/** What the rows looked like, in the terms the dashboard uses. */
const describe = (userId: string, rows: Row[]) => {
  const state = effectiveState(userId);
  return rows.map((row) => ({
    id: row.id,
    date: row.date,
    merchant: row.merchant,
    amount: row.amount,
    ...state(row),
  }));
};

/** Reads the state before the change runs, then reports both sides. */
const report = (userId: string, ids: string[], change: () => Snapshot) => {
  const requested = [...new Set(ids)];
  const find = openUserDb(userId).prepare("SELECT * FROM transactions WHERE id = ?");
  const load = () => requested.flatMap((id): Row[] => {
    const row = find.get(id) as Row | undefined;
    return row ? [row] : [];
  });
  const previous = describe(userId, load());
  const snapshot = change();
  const current = describe(userId, load());
  return {
    changed: current.length,
    notFound: requested.filter((id) => !current.some((row) => row.id === id)),
    previous,
    current,
    replacedRules: snapshot.rules?.map(({ pattern, category: was }) => ({ pattern, category: was })) ?? [],
  };
};

// One object, not a union: model APIs and MCP require `type: "object"` at the top of a tool's schema.
const setCategoriesInput = z
  .strictObject({ ids: rowIds.optional(), merchant: z.string().trim().min(2).max(100).optional(), category })
  .refine((input) => (input.ids === undefined) !== (input.merchant === undefined), "Give either ids or merchant");

/** How many stored rows a "contains" rule with this text covers. */
const countMatches = (userId: string, merchant: string): number => {
  const rule = prepareRules([{ pattern: merchant, category: "" }]);
  const rows = openUserDb(userId)
    .prepare("SELECT merchant, description, counterparty FROM transactions")
    .all() as Row[];
  return rows.filter((row) => matchRule(rule, `${row.merchant} ${row.description} ${row.counterparty ?? ""}`) !== null).length;
};

const setCategories: AgentTool<z.infer<typeof setCategoriesInput>> = {
  name: "set_categories",
  description:
    "Change categories. Give exactly one of: `ids` of transactions to change just those rows, or `merchant` (text that " +
    "a transaction contains) to save a rule covering all past and future matches. Manual edits win over rules. A rule " +
    "can be removed by the user on the Transactions page.",
  scope: "write",
  input: setCategoriesInput,
  async execute({ userId }, input) {
    const { ids: chosen, category: next } = input;
    if (chosen) return report(userId, chosen, () => setCategory(userId, chosen, next));
    const merchant = input.merchant!;
    const saved = saveRules(userId, [merchant], next);
    return {
      rule: { pattern: merchant, category: next },
      matchingTransactions: countMatches(userId, merchant),
      replacedRules: saved.rules.map(({ pattern, category: was }) => ({ pattern, category: was })),
    };
  },
};

const markInput = z.strictObject({ ids: rowIds, internal: z.boolean() });

const markInternal: AgentTool<z.infer<typeof markInput>> = {
  name: "mark_internal_transfers",
  description:
    "Mark transactions as transfers between the user's own accounts (internal: true), which keeps them out of income " +
    "and expenses, or remove that mark (internal: false).",
  scope: "write",
  input: markInput,
  async execute({ userId }, input) {
    return report(userId, input.ids, () => setInternal(userId, input.ids, input.internal));
  },
};

const plannedInput = z.strictObject({ items: z.array(plannedFields).min(1).max(50) });

const addPlannedTransactions: AgentTool<z.infer<typeof plannedInput>> = {
  name: "add_planned_transactions",
  description:
    "Add expected future income or expenses (negative amount = money out, in the account currency). They only " +
    "show on the dashboard when 'include planned' is on. Real past transactions cannot be added this way.",
  scope: "write",
  input: plannedInput,
  async execute({ userId }, { items }) {
    const added = addPlanned(userId, items);
    return { added: items.map((item, index) => ({ id: added[index], ...item })) };
  },
};

const currencyInput = z.strictObject({ currency: z.enum(SUPPORTED_CURRENCIES) });

const setDisplayCurrency: AgentTool<z.infer<typeof currencyInput>> = {
  name: "set_display_currency",
  description: "Change the currency in which totals and the dashboard are shown. Amounts stay stored in their account currency.",
  scope: "write",
  input: currencyInput,
  async execute({ userId }, { currency }) {
    const previous = getSetting<string>(userId, DISPLAY_CURRENCY_SETTING);
    setSetting(userId, DISPLAY_CURRENCY_SETTING, currency);
    return { currency, previous };
  },
};

export const transactionsTools: AgentTool<unknown>[] = [
  setCategories,
  markInternal,
  addPlannedTransactions,
  setDisplayCurrency,
] as AgentTool<unknown>[];
