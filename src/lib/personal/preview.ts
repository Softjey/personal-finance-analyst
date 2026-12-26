/** What a rule would change before it is saved, and why a row has its category. */
import { openUserDb } from "@/lib/db";
import { fromStored, loadResolver, createResolver, type ActiveRule, type Resolved, type ResolveRow, type StoredRowColumns } from "./resolver";
import { PersonalError } from "./store";
import { ruleInputSchema, type RuleInput } from "./schemas";
import type { RuleActions } from "./types";

type Row = StoredRowColumns & { id: string; currency: string; transfer_of: string | null };

const loadRows = (userId: string): Row[] =>
  openUserDb(userId)
    .prepare("SELECT t.*, a.currency FROM transactions t JOIN accounts a ON a.id = t.account_id ORDER BY t.date DESC, t.seq DESC, t.rowid DESC")
    .all() as unknown as Row[];

export interface PreviewState {
  category: string;
  internal: boolean;
  merchant: string;
  excluded: boolean;
  /** Joined, so two states are easy to compare. */
  labels: string;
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
}

export interface RulePreview {
  /** Rows the conditions match. */
  matched: number;
  /** Matched rows that would look different. */
  changed: number;
  /** Matched rows that keep their category because it was set by hand. */
  manual: number;
  sample: PreviewRow[];
  conflicts: Conflict[];
}

const state = (resolved: Resolved): PreviewState => ({
  category: resolved.category,
  internal: resolved.isInternal,
  merchant: resolved.merchant,
  excluded: resolved.excluded,
  labels: (resolved.labels ?? []).join(", "),
});

const differs = (a: PreviewState, b: PreviewState): boolean =>
  a.category !== b.category || a.internal !== b.internal || a.merchant !== b.merchant || a.excluded !== b.excluded || a.labels !== b.labels;

/** True when two rules set the same thing to different values. */
const clash = (a: RuleActions, b: RuleActions): boolean => {
  const classification = (x: RuleActions) => x.transferAccountId ?? x.category ?? (x.notTransfer ? "!transfer" : undefined);
  const first = classification(a);
  const second = classification(b);
  if (first !== undefined && second !== undefined && first !== second) return true;
  return a.merchant !== undefined && b.merchant !== undefined && a.merchant !== b.merchant;
};

export interface PreviewOptions {
  /** The rule being edited: it is replaced, at its place. A new rule goes on top. */
  ruleId?: string;
  limit?: number;
}

export const previewRule = (userId: string, input: RuleInput, { ruleId, limit = 20 }: PreviewOptions = {}): RulePreview => {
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
    }
  }
  if (parsed.data.enabled !== false) rules.splice(position, 0, candidate);
  const next = createResolver(current.catalog, rules);
  const only = createResolver(current.catalog, [candidate]);

  const result: RulePreview = { matched: 0, changed: 0, manual: 0, sample: [], conflicts: [] };
  const conflicts = new Map<string, Conflict>();
  for (const stored of loadRows(userId)) {
    const row: ResolveRow = fromStored(stored, stored.currency);
    if (only.matching(row).length === 0) continue;
    result.matched += 1;
    if (row.manualCategory) result.manual += 1;
    const before = state(current.resolve(row));
    const after = state(next.resolve(row));
    for (const index of next.matching(row)) {
      const other = next.rules[index];
      if (other === candidate || other.id.startsWith("own:") || !clash(candidate.actions, other.actions)) continue;
      const wins = index > position ? "this" : "other";
      const entry = conflicts.get(other.id) ?? { ruleId: other.id, count: 0, wins };
      entry.count += 1;
      conflicts.set(other.id, entry);
    }
    if (!differs(before, after)) continue;
    result.changed += 1;
    if (result.sample.length < limit) {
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
    .prepare("SELECT t.*, a.currency FROM transactions t JOIN accounts a ON a.id = t.account_id WHERE t.id = ?")
    .get(transactionId) as Row | undefined;
  if (!stored) throw new PersonalError("not_found", "transaction");
  const resolver = loadResolver(userId);
  const row = fromStored(stored, stored.currency);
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
