/**
 * Small, reversible changes an agent may make. Nothing here deletes. Every result says what changed
 * and what the values were before, so the person or the agent can put them back.
 */
import { z } from "zod";
import { openUserDb } from "@/lib/db";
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
const report = (userId: string, requested: string[], change: () => Snapshot) => {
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

const setCategoriesInput = z.union([
  z.strictObject({ ids: rowIds, category }),
  z.strictObject({ merchant: z.string().trim().min(2).max(100), category }),
]);

const setCategories: AgentTool<z.infer<typeof setCategoriesInput>> = {
  name: "set_categories",
  description:
    "Change categories. Either give `ids` of transactions to change just those rows, or give `merchant` (text that " +
    "a transaction contains) to save a rule covering all past and future matches. Manual edits win over rules.",
  scope: "write",
  input: setCategoriesInput,
  async execute({ userId }, input) {
    if ("ids" in input) return report(userId, input.ids, () => setCategory(userId, input.ids, input.category));
    const saved = saveRules(userId, [input.merchant], input.category);
    return {
      rule: { pattern: input.merchant, category: input.category },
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

export const transactionsTools: AgentTool<unknown>[] = [setCategories, markInternal, addPlannedTransactions] as AgentTool<unknown>[];
