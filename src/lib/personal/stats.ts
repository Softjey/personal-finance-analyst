/** How many rows each rule has, which rules meet on the same rows, and what removing a category moves. */
import { openUserDb } from "@/lib/db";
import { createResolver, fromStored, loadResolver, type ActiveRule, type Resolver, type StoredRowColumns } from "./resolver";
import { storedId } from "./split";
import { listRules, loadCatalog } from "./store";
import type { Rule, RuleActions, RuleExample, RuleOverlap, RuleStats } from "./types";

export type StoredRow = StoredRowColumns & { id: string; currency: string; account_kind: string };

export const loadRows = (userId: string): StoredRow[] =>
  openUserDb(userId)
    .prepare(
      "SELECT t.*, a.currency, a.kind AS account_kind FROM transactions t JOIN accounts a ON a.id = t.account_id ORDER BY t.date DESC, t.seq DESC, t.rowid DESC"
    )
    .all() as unknown as StoredRow[];

export const resolveInput = (row: StoredRow) => fromStored(row, { currency: row.currency, kind: row.account_kind });

/** The things a rule changes, each with its value: the highest matching rule wins each one. */
export const effectsOf = (actions: RuleActions): [field: string, value: string][] => {
  const classification = actions.split
    ? JSON.stringify(actions.split)
    : (actions.transferAccountId ?? actions.category ?? (actions.notTransfer ? "!transfer" : undefined));
  return [
    ...(classification === undefined ? [] : [["classification", classification] as [string, string]]),
    ...(actions.merchant === undefined ? [] : [["merchant", actions.merchant] as [string, string]]),
    ...(actions.note === undefined ? [] : [["note", actions.note] as [string, string]]),
  ];
};

const exampleOf = (row: StoredRow): RuleExample => ({
  id: row.id,
  date: row.date,
  amount: row.amount,
  currency: row.currency,
  merchant: row.merchant,
});

const addTo = (list: RuleOverlap[], ruleId: string, row: StoredRow) => {
  const found = list.find((item) => item.ruleId === ruleId);
  if (found) found.count += 1;
  else list.push({ ruleId, count: 1, example: exampleOf(row) });
};

/** One entry per stored rule, in priority order. Disabled rules count matches only. */
export const ruleStats = (userId: string): RuleStats[] => {
  const rules: Rule[] = listRules(userId);
  if (!rules.length) return [];
  const stats = new Map<string, RuleStats>(
    rules.map((rule) => [rule.id, { ruleId: rule.id, matched: 0, applied: 0, manual: 0, beats: [], beatenBy: [] }])
  );
  const enabled: Resolver = loadResolver(userId);
  const disabled: ActiveRule[] = rules.filter((rule) => !rule.enabled);
  const off = disabled.length ? createResolver(enabled.catalog, disabled) : null;
  // One resolver per rule that may not fit a row (a split, a transfer), to ask whether it does.
  const conditional = new Map(
    enabled.rules
      .filter((rule) => rule.actions.split || rule.actions.transferAccountId)
      .map((rule) => [rule.id, createResolver(enabled.catalog, [rule], enabled.debts)])
  );

  for (const row of loadRows(userId)) {
    const input = resolveInput(row);
    for (const at of off?.matching(input) ?? []) stats.get(off!.rules[at].id)!.matched += 1;
    const taken = new Map<string, { value: string; ruleId: string }>();
    for (const at of enabled.matching(input)) {
      const rule = enabled.rules[at];
      const own = stats.get(rule.id);
      // Rules of not-imported accounts come after the person's own and are not listed.
      if (!own) continue;
      own.matched += 1;
      if (row.manual_category) own.manual += 1;
      let effects = effectsOf(rule.actions).filter(([field]) => !(row.manual_category && field === "classification"));
      // A split or transfer that does not fit the row leaves the choice to the next rule.
      if (conditional.has(rule.id) && !row.manual_category && !conditional.get(rule.id)!.resolve(input).ruleId) {
        effects = effects.filter(([field]) => field !== "classification");
      }
      let wins = rule.actions.exclude === true;
      const losses = new Set<string>();
      for (const [field, value] of effects) {
        const first = taken.get(field);
        if (!first) {
          taken.set(field, { value, ruleId: rule.id });
          wins = true;
        } else if (first.value === value) wins = true;
        else losses.add(first.ruleId);
      }
      if (wins) own.applied += 1;
      for (const winner of losses) {
        addTo(own.beatenBy, winner, row);
        addTo(stats.get(winner)!.beats, rule.id, row);
      }
    }
  }
  return rules.map((rule) => stats.get(rule.id)!);
};

export interface Removal {
  /** Operations showing in the category now. */
  operations: number;
  /** Rules naming it. */
  rules: number;
  /** The busiest sibling in the group; null means no category. */
  suggested: string | null;
}

export const removalImpact = (userId: string, categoryId: string): Removal => {
  const catalog = loadCatalog(userId);
  const resolver = loadResolver(userId);
  const counts = new Map<string, Set<string>>();
  for (const row of loadRows(userId)) {
    const result = resolver.resolve(resolveInput(row));
    for (const { category } of result.split ?? [result]) {
      let ids = counts.get(category);
      if (!ids) counts.set(category, (ids = new Set()));
      ids.add(storedId(row.id));
    }
  }
  const group = catalog.groupOf(categoryId);
  const suggested = catalog.categories
    .filter((item) => item.id !== categoryId && !item.removed && !item.hidden && item.group === group && item.id !== "Internal Transfer")
    .sort((a, b) => (counts.get(b.id)?.size ?? 0) - (counts.get(a.id)?.size ?? 0))[0];
  return {
    operations: counts.get(categoryId)?.size ?? 0,
    rules: listRules(userId).filter(
      (rule) => rule.actions.category === categoryId || rule.actions.split?.some((part) => part.category === categoryId)
    ).length,
    suggested: suggested?.id ?? null,
  };
};
