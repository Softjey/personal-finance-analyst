/** What a rule would change before it is saved, and why a row has its category. */
import { openUserDb } from "@/lib/db";
import { createResolver, loadResolver, type ActiveRule, type Resolved } from "./resolver";
import { ruleInputSchema, type RuleInput } from "./schemas";
import { effectsOf, loadRows, resolveInput, type StoredRow } from "./stats";
import { storedId } from "./split";
import { listRules, PersonalError } from "./store";
import type { RuleActions, RuleExample } from "./types";

export interface PreviewState {
  category: string;
  internal: boolean;
  merchant: string;
  excluded: boolean;
  note?: string;
  split?: { amount: number; category: string; debtAccountId?: string }[];
}

export interface PreviewRow {
  id: string;
  date: string;
  amount: number;
  currency: string;
  description: string;
  before: PreviewState;
  after: PreviewState;
}

export interface Conflict {
  ruleId: string;
  /** Rows both rules match and would treat differently. */
  count: number;
  /** Which one decides those rows. */
  wins: "this" | "other";
  example: RuleExample;
}

export interface RulePreview {
  /** Rows the conditions match. */
  matched: number;
  /** Matched rows that would look different. */
  changed: number;
  /** Matched rows that keep their category because it was set by hand. */
  manual: number;
  /** Matched rows the split does not fit. */
  splitSkipped: number;
  sample: PreviewRow[];
  conflicts: Conflict[];
}

const state = (resolved: Resolved): PreviewState => ({
  category: resolved.category,
  internal: resolved.isInternal,
  merchant: resolved.merchant,
  excluded: resolved.excluded,
  ...(resolved.note === undefined ? {} : { note: resolved.note }),
  ...(resolved.split
    ? {
        split: resolved.split.map(({ amount, category, debtAccountId }) => ({
          amount,
          category,
          ...(debtAccountId ? { debtAccountId } : {}),
        })),
      }
    : {}),
});

const differs = (a: PreviewState, b: PreviewState): boolean => JSON.stringify(a) !== JSON.stringify(b);

/** True when two rules set the same thing to different values. */
const clash = (a: RuleActions, b: RuleActions): boolean => {
  const other = new Map(effectsOf(b));
  return effectsOf(a).some(([field, value]) => other.has(field) && other.get(field) !== value);
};

export interface PreviewOptions {
  /** The rule being edited: it is replaced, at its place. A new rule goes on top. */
  ruleId?: string;
  limit?: number;
  /** Sample every matched row, not only those that would change. */
  matches?: boolean;
}

export const previewRule = (userId: string, input: RuleInput, { ruleId, limit = 20, matches = false }: PreviewOptions = {}): RulePreview => {
  const parsed = ruleInputSchema.safeParse(input);
  if (!parsed.success) throw new PersonalError("invalid");
  const current = loadResolver(userId);
  const candidate: ActiveRule = { id: "preview", conditions: parsed.data.conditions, actions: parsed.data.actions };
  const rules = [...current.rules];
  let position = 0;
  if (ruleId) {
    const at = rules.findIndex((rule) => rule.id === ruleId);
    if (at >= 0) {
      position = at;
      rules.splice(at, 1);
    } else {
      // A switched-off rule keeps its place too: below the rules above it that are on.
      const stored = listRules(userId);
      const own = stored.findIndex((rule) => rule.id === ruleId);
      if (own >= 0) position = stored.slice(0, own).filter((rule) => rule.enabled).length;
    }
  }
  if (parsed.data.enabled !== false) rules.splice(position, 0, candidate);
  const next = createResolver(current.catalog, rules, current.debts);
  const only = createResolver(current.catalog, [candidate], current.debts);

  const result: RulePreview = { matched: 0, changed: 0, manual: 0, splitSkipped: 0, sample: [], conflicts: [] };
  const conflicts = new Map<string, Conflict>();
  for (const stored of loadRows(userId)) {
    const row = resolveInput(stored);
    if (only.matching(row).length === 0) continue;
    result.matched += 1;
    if (row.manualCategory) result.manual += 1;
    else if (candidate.actions.split && !only.resolve(row).split) result.splitSkipped += 1;
    const before = state(current.resolve(row));
    const after = state(next.resolve(row));
    for (const index of next.matching(row)) {
      const other = next.rules[index];
      if (other === candidate || other.id.startsWith("own:") || !clash(candidate.actions, other.actions)) continue;
      const wins = index > position ? "this" : "other";
      const entry = conflicts.get(other.id) ?? { ruleId: other.id, count: 0, wins, example: exampleOf(stored) };
      entry.count += 1;
      conflicts.set(other.id, entry);
    }
    const changed = differs(before, after);
    if (changed) result.changed += 1;
    if ((changed || matches) && result.sample.length < limit) {
      result.sample.push({
        id: stored.id,
        date: stored.date,
        amount: stored.amount,
        currency: stored.currency,
        description: stored.description,
        before,
        after,
      });
    }
  }
  result.conflicts = [...conflicts.values()].sort((a, b) => b.count - a.count);
  return result;
};

const exampleOf = (row: StoredRow): RuleExample => ({
  id: row.id,
  date: row.date,
  amount: row.amount,
  currency: row.currency,
  merchant: row.merchant,
});

export interface Explanation extends Resolved {
  /** What the import stored, before edits and rules. */
  importCategory: string;
  manualCategory: string | null;
  /** Every rule that matches, strongest first; `own:<id>` ones come from not-imported accounts. */
  matchingRules: ActiveRule[];
  /** Set when the decided category is hidden and shows as another one. */
  replaced?: string;
}

export const explainRow = (userId: string, transactionId: string): Explanation => {
  const stored = openUserDb(userId)
    .prepare("SELECT t.*, a.currency, a.kind AS account_kind FROM transactions t JOIN accounts a ON a.id = t.account_id WHERE t.id = ?")
    .get(storedId(transactionId)) as StoredRow | undefined;
  if (!stored) throw new PersonalError("not_found", "transaction");
  const resolver = loadResolver(userId);
  const row = resolveInput(stored);
  const resolved = resolver.resolve(row);
  const decided =
    row.manualCategory ??
    (resolved.ruleId ? resolver.rules.find((rule) => rule.id === resolved.ruleId)?.actions.category : undefined) ??
    (resolved.source === "import" ? row.category : undefined);
  return {
    ...resolved,
    importCategory: row.category,
    manualCategory: row.manualCategory,
    matchingRules: resolver.matching(row).map((index) => resolver.rules[index]),
    ...(decided && decided !== resolved.category ? { replaced: decided } : {}),
  };
};
