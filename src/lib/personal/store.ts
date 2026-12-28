/**
 * Stored personal model of one user. Every write takes a list, happens in one transaction (all or
 * nothing) and throws {@link PersonalError}; inputs are validated here, so any caller is safe.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { groupOf as builtInGroupOf } from "@/lib/categories";
import { openUserDb, transaction, type Database } from "@/lib/db";
import { suggestCategoryColor, suggestGroupColor } from "./palette";
import { buildCatalogData, createCatalog, PROTECTED_CATEGORIES, type Catalog, type CategoryOverride, type GroupOverride } from "./catalog";
import {
  categoryInputSchema,
  categoryPatchSchema,
  categoryRemovalSchema,
  groupInputSchema,
  groupPatchSchema,
  notePatchSchema,
  noteTextSchema,
  ownAccountInputSchema,
  ownAccountPatchSchema,
  PERSONAL_LIMITS,
  ruleInputSchema,
  rulePatchSchema,
  type CategoryInput,
  type CategoryPatch,
  type CategoryRemoval,
  type GroupInput,
  type GroupPatch,
  type NotePatch,
  type OwnAccountInput,
  type OwnAccountPatch,
  type RuleInput,
  type RulePatch,
 withoutLabel, } from "./schemas";
import type { MemoryNote, OwnAccount, Rule, RuleActions, RuleConditions } from "./types";

export type PersonalErrorCode = "invalid" | "not_found" | "limit" | "duplicate" | "protected";

export class PersonalError extends Error {
  constructor(
    readonly code: PersonalErrorCode,
    readonly detail?: string
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "PersonalError";
  }
}

const parse = <T extends z.ZodType>(schema: T, value: unknown): z.output<T> => {
  const result = schema.safeParse(value);
  if (!result.success) throw new PersonalError("invalid", z.prettifyError(result.error));
  return result.data;
};

const batch = <T extends z.ZodType>(schema: T, values: readonly unknown[]): z.output<T>[] => {
  if (values.length > PERSONAL_LIMITS.batch) throw new PersonalError("limit");
  return values.map((value) => parse(schema, value));
};

const newId = (prefix: string): string => `${prefix}_${randomUUID().replaceAll("-", "").slice(0, 12)}`;

const count = (db: Database, table: string, where = "1"): number =>
  Number((db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get() as { n: number }).n);

/* ---------- Categories and groups ---------- */

interface CategoryRow {
  id: string;
  name: string | null;
  group_id: string | null;
  color: string | null;
  hidden: number;
  replaced_by: string | null;
  removed: number;
}

export const loadCatalog = (userId: string): Catalog => {
  const db = openUserDb(userId);
  const categories = (db.prepare("SELECT * FROM categories ORDER BY created_at, rowid").all() as unknown as CategoryRow[]).map(
    (row): CategoryOverride => ({
      id: row.id,
      name: row.name,
      group: row.group_id,
      color: row.color,
      hidden: row.hidden === 1,
      replacedBy: row.replaced_by,
      removed: row.removed === 1,
    })
  );
  const groups = (
    db.prepare("SELECT id, name, color, removed FROM category_groups ORDER BY created_at, rowid").all() as unknown as {
      id: string;
      name: string | null;
      color: string | null;
      removed: number;
    }[]
  ).map((row): GroupOverride => ({ id: row.id, name: row.name, color: row.color, removed: row.removed === 1 }));
  return createCatalog(buildCatalogData(categories, groups));
};

/** Names must tell categories and groups apart, in any capitals; built-in English names are taken too. */
const assertFreeName = (catalog: Catalog, name: string, ownId: string | null): void => {
  const wanted = name.toLowerCase();
  const taken = [...catalog.categories.filter((item) => !item.removed), ...catalog.groups].some(
    (item) => item.id !== ownId && (item.name ?? item.id).toLowerCase() === wanted
  );
  if (taken) throw new PersonalError("duplicate", name);
};

const assertGroup = (catalog: Catalog, group: string, ownId: string): void => {
  if (group !== ownId && !catalog.group(group)) throw new PersonalError("not_found", group);
};

/** Saves the whole change of one category, keeping what is stored but not touched. */
const putCategory = (db: Database, id: string, values: Partial<CategoryRow>): void => {
  const current = (db.prepare("SELECT * FROM categories WHERE id = ?").get(id) as CategoryRow | undefined) ?? null;
  const next = {
    name: null,
    group_id: null,
    color: null,
    hidden: 0,
    replaced_by: null,
    removed: 0,
    ...current,
    ...values,
  };
  db.prepare(
    `INSERT INTO categories (id, name, group_id, color, hidden, replaced_by, removed, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, group_id = excluded.group_id, color = excluded.color,
       hidden = excluded.hidden, replaced_by = excluded.replaced_by, removed = excluded.removed, is_demo = 0`
  ).run(id, next.name, next.group_id, next.color, next.hidden, next.replaced_by, next.removed, Date.now());
};

export const createCategories = (userId: string, inputs: readonly CategoryInput[]): string[] => {
  const items = batch(categoryInputSchema, inputs);
  const db = openUserDb(userId);
  return transaction(db, () =>
    items.map((item) => {
      const catalog = loadCatalog(userId);
      if (catalog.categories.filter((c) => !c.builtIn && !c.removed).length >= PERSONAL_LIMITS.categories) {
        throw new PersonalError("limit");
      }
      assertFreeName(catalog, item.name, null);
      const id = newId("cat");
      if (item.group) assertGroup(catalog, item.group, id);
      const color = item.color ?? suggestCategoryColor(catalog, item.group ?? null, id);
      putCategory(db, id, { name: item.name, group_id: item.group ?? null, color });
      return id;
    })
  );
};

/** A category that may be changed; "Internal Transfer" and the two "Other" ones always stay. */
const existing = (catalog: Catalog, id: string) => {
  const info = catalog.get(id);
  if (!info || info.removed) throw new PersonalError("not_found", id);
  return info;
};

const assertReplacement = (catalog: Catalog, id: string, target: string): void => {
  const info = existing(catalog, target);
  if (target === id || info.hidden || target === "Internal Transfer") throw new PersonalError("invalid", "replacement");
};

export const updateCategories = (userId: string, patches: readonly CategoryPatch[]): void => {
  const items = batch(categoryPatchSchema, patches);
  const db = openUserDb(userId);
  transaction(db, () => {
    for (const patch of items) {
      const catalog = loadCatalog(userId);
      const info = existing(catalog, patch.id);
      if (patch.name) assertFreeName(catalog, patch.name, patch.id);
      // Only own categories can lose their name.
      if (patch.name === null && !info.builtIn) throw new PersonalError("invalid", "name");
      if (patch.group) assertGroup(catalog, patch.group, patch.id);
      if (patch.hidden && PROTECTED_CATEGORIES.has(patch.id)) throw new PersonalError("protected", patch.id);
      const hidden = patch.hidden ?? info.hidden;
      if (patch.replacedBy) {
        if (!hidden) throw new PersonalError("invalid", "replacement of a shown category");
        assertReplacement(catalog, patch.id, patch.replacedBy);
      }
      const values: Partial<CategoryRow> = {};
      if (patch.name !== undefined) values.name = patch.name;
      if (patch.group !== undefined) values.group_id = patch.group;
      if (patch.color !== undefined) values.color = patch.color;
      if (patch.hidden !== undefined) values.hidden = patch.hidden ? 1 : 0;
      if (patch.replacedBy !== undefined) values.replaced_by = patch.replacedBy;
      // Shown again: its rows come back to it.
      if (patch.hidden === false) values.replaced_by = null;
      putCategory(db, patch.id, values);
    }
  });
};

/**
 * Removes categories: their rows, rules and planned payments show under `moveTo` from now on, or
 * under no category. An own one is gone; a built-in one is hidden and can be shown again.
 */
export const deleteCategories = (userId: string, removals: readonly CategoryRemoval[]): void => {
  const items = batch(categoryRemovalSchema, removals);
  const db = openUserDb(userId);
  transaction(db, () => {
    for (const { id, moveTo } of items) {
      const catalog = loadCatalog(userId);
      const info = existing(catalog, id);
      if (PROTECTED_CATEGORIES.has(id)) throw new PersonalError("protected", id);
      if (moveTo !== null) assertReplacement(catalog, id, moveTo);
      const none = id === "Income" ? "Other Income" : "Other Expense";
      // An own category without a replacement falls back by the sign of each row.
      putCategory(db, id, { hidden: 1, removed: info.builtIn ? 0 : 1, replaced_by: moveTo ?? (info.builtIn ? none : null) });
      // Categories hidden into this one follow it.
      db.prepare("UPDATE categories SET replaced_by = ? WHERE replaced_by = ? AND id != ?").run(moveTo ?? none, id, id);
      moveRules(db, userId, id, moveTo);
    }
  });
};

/** Rules naming a removed category name its replacement; without one they lose that action. */
const moveRules = (db: Database, userId: string, from: string, to: string | null): void => {
  for (const rule of listRules(userId)) {
    const actions: RuleActions = { ...rule.actions };
    if (actions.category === from) {
      if (to === null) delete actions.category;
      else actions.category = to;
    } else if (actions.split?.some((part) => part.category === from)) {
      actions.split = actions.split.map((part) => (part.category === from ? { ...part, category: to ?? "Other Expense" } : part));
    } else continue;
    if (Object.keys(actions).length === 0) db.prepare("DELETE FROM rules WHERE id = ?").run(rule.id);
    else db.prepare("UPDATE rules SET actions = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(actions), Date.now(), rule.id);
  }
};

const putGroup = (db: Database, id: string, values: { name?: string | null; color?: string | null; removed?: number }): void => {
  const current = db.prepare("SELECT name, color, removed FROM category_groups WHERE id = ?").get(id) as
    | { name: string | null; color: string | null; removed: number }
    | undefined;
  const next = { name: null, color: null, removed: 0, ...current, ...values };
  db.prepare(
    `INSERT INTO category_groups (id, name, color, removed, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, color = excluded.color, removed = excluded.removed, is_demo = 0`
  ).run(id, next.name, next.color, next.removed, Date.now());
};

/** Makes the group hold exactly these categories; those taken out stand alone or go home. */
const setMembers = (db: Database, userId: string, group: string, members: readonly string[]): void => {
  const catalog = loadCatalog(userId);
  for (const id of members) existing(catalog, id);
  const wanted = new Set(members);
  for (const category of catalog.categories) {
    if (category.removed) continue;
    if (wanted.has(category.id)) {
      if (category.group !== group) putCategory(db, category.id, { group_id: group });
    } else if (category.group === group && category.id !== group) {
      // A built-in one whose own group this is would otherwise stay.
      putCategory(db, category.id, { group_id: category.builtIn && builtInGroupOf(category.id) === group ? category.id : null });
    }
  }
};

export const createGroups = (userId: string, inputs: readonly GroupInput[]): string[] => {
  const items = batch(groupInputSchema, inputs);
  const db = openUserDb(userId);
  return transaction(db, () =>
    items.map((item) => {
      const catalog = loadCatalog(userId);
      if (catalog.groups.filter((group) => !group.builtIn).length >= PERSONAL_LIMITS.groups) throw new PersonalError("limit");
      assertFreeName(catalog, item.name, null);
      const id = newId("grp");
      putGroup(db, id, { name: item.name, color: item.color ?? suggestGroupColor(catalog, id) });
      if (item.categories) setMembers(db, userId, id, item.categories);
      return id;
    })
  );
};

export const updateGroups = (userId: string, patches: readonly GroupPatch[]): void => {
  const items = batch(groupPatchSchema, patches);
  const db = openUserDb(userId);
  transaction(db, () => {
    for (const patch of items) {
      const catalog = loadCatalog(userId);
      const group = catalog.group(patch.id);
      if (!group) throw new PersonalError("not_found", patch.id);
      if (patch.name) assertFreeName(catalog, patch.name, patch.id);
      if (patch.name === null && !group.builtIn) throw new PersonalError("invalid", "name");
      putGroup(db, patch.id, {
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.color !== undefined ? { color: patch.color } : {}),
      });
      if (patch.categories) setMembers(db, userId, patch.id, patch.categories);
    }
  });
};

/** Removes groups; their categories stay, standing alone or back in their built-in group. */
export const deleteGroups = (userId: string, ids: readonly string[]): void => {
  const items = batch(z.string().max(64), ids);
  const db = openUserDb(userId);
  transaction(db, () => {
    for (const id of items) {
      if (!loadCatalog(userId).group(id)) throw new PersonalError("not_found", id);
      putGroup(db, id, { removed: 1 });
      db.prepare("UPDATE categories SET group_id = NULL WHERE group_id = ?").run(id);
    }
  });
};

/* ---------- Rules ---------- */

interface RuleRow {
  id: string;
  enabled: number;
  conditions: string;
  actions: string;
  created_by: string;
  is_demo: number;
  created_at: number;
  updated_at: number;
}

const toRule = (row: RuleRow): Rule => ({
  id: row.id,
  enabled: row.enabled === 1,
  conditions: JSON.parse(row.conditions) as RuleConditions,
  actions: withoutLabel(JSON.parse(row.actions) as RuleActions),
  createdBy: row.created_by,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/** In order of priority: the first matching one wins. `withoutDemo` for rows that will outlive the demo. */
export const listRules = (userId: string, { withoutDemo = false } = {}): Rule[] =>
  (
    openUserDb(userId)
      .prepare(`SELECT * FROM rules ${withoutDemo ? "WHERE is_demo = 0" : ""} ORDER BY position, created_at DESC, rowid DESC`)
      .all() as unknown as RuleRow[]
  ).map(toRule)
    // A rule that only labelled has nothing left to do.
    .filter((rule) => Object.keys(rule.actions).length > 0);

const sameConditions = (a: RuleConditions, b: RuleConditions): boolean => {
  const normal = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(normal)
      : value && typeof value === "object"
        ? Object.entries(value)
            .filter(([, v]) => v !== undefined && v !== false)
            .sort(([x], [y]) => x.localeCompare(y))
            .map(([key, v]) => [key, normal(v)])
        : value;
  return JSON.stringify(normal(a)) === JSON.stringify(normal(b));
};

/** Own accounts a transfer rule may point to: stored accounts and ones listed as not imported. */
const assertTargets = (db: Database, userId: string, actions: RuleActions): void => {
  if (actions.transferAccountId) {
    const found =
      db.prepare("SELECT 1 FROM accounts WHERE id = ?").get(actions.transferAccountId) ??
      db.prepare("SELECT 1 FROM own_accounts WHERE id = ?").get(actions.transferAccountId);
    if (!found) throw new PersonalError("not_found", "account");
  }
  for (const { debtAccountId } of actions.split ?? []) {
    if (debtAccountId && !db.prepare("SELECT 1 FROM accounts WHERE id = ? AND type = 'debt'").get(debtAccountId)) {
      throw new PersonalError("not_found", "debt account");
    }
  }
  const catalog = loadCatalog(userId);
  for (const category of [actions.category, ...(actions.split ?? []).map((part) => part.category)]) {
    if (!category) continue;
    const info = catalog.get(category);
    if (!info || info.removed) throw new PersonalError("not_found", "category");
  }
};

export interface CreateRulesOptions {
  createdBy?: "user" | "agent" | "demo";
  /** "top" (the default) gives the new rules priority over the old ones. */
  at?: "top" | "bottom";
}

export interface CreatedRules {
  /** One id per input, in input order. */
  ids: string[];
  /** Ids that are new (the others updated a rule with the same conditions). */
  created: string[];
  /** Rules as they were before being updated. */
  previous: Rule[];
}

/** Adds rules; one with the same conditions as an existing rule replaces it, so there are no doubles. */
export const createRules = (userId: string, inputs: readonly RuleInput[], options: CreateRulesOptions = {}): CreatedRules => {
  const items = batch(ruleInputSchema, inputs);
  const db = openUserDb(userId);
  return transaction(db, () => {
    const result: CreatedRules = { ids: [], created: [], previous: [] };
    const rules = listRules(userId);
    const positions = db.prepare("SELECT COALESCE(MIN(position), 1) AS low, COALESCE(MAX(position), 0) AS high FROM rules").get() as {
      low: number;
      high: number;
    };
    const top = options.at !== "bottom";
    // The first input ends up on top of the others.
    let next = top ? positions.low - items.length : positions.high + 1;
    const insert = db.prepare(
      `INSERT INTO rules (id, position, enabled, conditions, actions, created_by, is_demo, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const now = Date.now();
    for (const item of items) {
      assertTargets(db, userId, item.actions);
      const position = next++;
      const same = rules.find((rule) => sameConditions(rule.conditions, item.conditions));
      if (same) {
        result.previous.push(same);
        db.prepare("UPDATE rules SET actions = ?, enabled = ?, position = ?, is_demo = 0, updated_at = ? WHERE id = ?").run(
          JSON.stringify(item.actions),
          item.enabled === false ? 0 : 1,
          position,
          now,
          same.id
        );
        same.actions = item.actions;
        result.ids.push(same.id);
        continue;
      }
      const id = newId("rule");
      insert.run(
        id,
        position,
        item.enabled === false ? 0 : 1,
        JSON.stringify(item.conditions),
        JSON.stringify(item.actions),
        options.createdBy ?? "user",
        options.createdBy === "demo" ? 1 : 0,
        now,
        now
      );
      rules.push({ id, enabled: true, conditions: item.conditions, actions: item.actions, createdBy: "user", createdAt: now, updatedAt: now });
      result.ids.push(id);
      result.created.push(id);
    }
    if (count(db, "rules") > PERSONAL_LIMITS.rules) throw new PersonalError("limit");
    return result;
  });
};

export const updateRules = (userId: string, patches: readonly RulePatch[]): void => {
  const items = batch(rulePatchSchema, patches);
  const db = openUserDb(userId);
  transaction(db, () => {
    for (const patch of items) {
      if (!db.prepare("SELECT 1 FROM rules WHERE id = ?").get(patch.id)) throw new PersonalError("not_found", patch.id);
      if (patch.actions) assertTargets(db, userId, patch.actions);
      const values: Record<string, string | number> = { updated_at: Date.now(), is_demo: 0 };
      if (patch.conditions) values.conditions = JSON.stringify(patch.conditions);
      if (patch.actions) values.actions = JSON.stringify(patch.actions);
      if (patch.enabled !== undefined) values.enabled = patch.enabled ? 1 : 0;
      db.prepare(`UPDATE rules SET ${Object.keys(values).map((key) => `${key} = ?`).join(", ")} WHERE id = ?`).run(
        ...Object.values(values),
        patch.id
      );
    }
  });
};

export const deleteRules = (userId: string, ids: readonly string[]): number => {
  const items = batch(z.string().max(64), ids);
  const db = openUserDb(userId);
  return transaction(db, () => {
    const remove = db.prepare("DELETE FROM rules WHERE id = ?");
    let removed = 0;
    for (const id of items) {
      if (remove.run(id).changes === 0) throw new PersonalError("not_found", id);
      removed += 1;
    }
    return removed;
  });
};

/** Puts the given rules first, in this order; the others follow in their old order. */
export const reorderRules = (userId: string, ids: readonly string[]): void => {
  const items = batch(z.string().max(64), [...new Set(ids)]);
  const db = openUserDb(userId);
  transaction(db, () => {
    const all = listRules(userId).map((rule) => rule.id);
    const known = new Set(all);
    for (const id of items) if (!known.has(id)) throw new PersonalError("not_found", id);
    const first = new Set(items);
    const update = db.prepare("UPDATE rules SET position = ? WHERE id = ?");
    [...items, ...all.filter((id) => !first.has(id))].forEach((id, index) => update.run(index + 1, id));
  });
};

/* ---------- Own accounts ---------- */

export const listOwnAccounts = (userId: string): OwnAccount[] =>
  (
    openUserDb(userId).prepare("SELECT id, name, digits, created_at FROM own_accounts ORDER BY created_at, rowid").all() as unknown as {
      id: string;
      name: string;
      digits: string;
      created_at: number;
    }[]
  ).map((row) => ({ id: row.id, name: row.name, digits: row.digits, createdAt: row.created_at }));

export const createOwnAccounts = (userId: string, inputs: readonly OwnAccountInput[], { demo = false } = {}): string[] => {
  const items = batch(ownAccountInputSchema, inputs);
  const db = openUserDb(userId);
  return transaction(db, () => {
    const insert = db.prepare("INSERT INTO own_accounts (id, name, digits, is_demo, created_at) VALUES (?, ?, ?, ?, ?)");
    const ids = items.map((item) => {
      const id = newId("own");
      insert.run(id, item.name, item.digits, demo ? 1 : 0, Date.now());
      return id;
    });
    if (count(db, "own_accounts") > PERSONAL_LIMITS.ownAccounts) throw new PersonalError("limit");
    return ids;
  });
};

export const updateOwnAccounts = (userId: string, patches: readonly OwnAccountPatch[]): void => {
  const items = batch(ownAccountPatchSchema, patches);
  const db = openUserDb(userId);
  transaction(db, () => {
    for (const { id, name, digits } of items) {
      const changes = db
        .prepare("UPDATE own_accounts SET name = COALESCE(?, name), digits = COALESCE(?, digits), is_demo = 0 WHERE id = ?")
        .run(name ?? null, digits ?? null, id).changes;
      if (changes === 0) throw new PersonalError("not_found", id);
    }
  });
};

export const deleteOwnAccounts = (userId: string, ids: readonly string[]): void => {
  const items = batch(z.string().max(64), ids);
  const db = openUserDb(userId);
  transaction(db, () => {
    for (const id of items) {
      if (db.prepare("DELETE FROM own_accounts WHERE id = ?").run(id).changes === 0) throw new PersonalError("not_found", id);
    }
  });
};

/* ---------- Memory ---------- */

export const listMemory = (userId: string): MemoryNote[] =>
  (
    openUserDb(userId).prepare("SELECT * FROM memory_notes ORDER BY created_at, rowid").all() as unknown as {
      id: string;
      text: string;
      created_by: string;
      created_at: number;
      updated_at: number;
    }[]
  ).map((row) => ({ id: row.id, text: row.text, createdBy: row.created_by, createdAt: row.created_at, updatedAt: row.updated_at }));

export const addMemory = (userId: string, texts: readonly string[], createdBy: "user" | "agent" | "demo" = "user"): string[] => {
  const items = batch(noteTextSchema, texts);
  const db = openUserDb(userId);
  return transaction(db, () => {
    const insert = db.prepare(
      "INSERT INTO memory_notes (id, text, created_by, is_demo, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
    );
    const now = Date.now();
    const ids = items.map((text) => {
      const id = newId("note");
      insert.run(id, text, createdBy, createdBy === "demo" ? 1 : 0, now, now);
      return id;
    });
    if (count(db, "memory_notes") > PERSONAL_LIMITS.notes) throw new PersonalError("limit");
    return ids;
  });
};

export const updateMemory = (userId: string, patches: readonly NotePatch[]): void => {
  const items = batch(notePatchSchema, patches);
  const db = openUserDb(userId);
  transaction(db, () => {
    for (const { id, text } of items) {
      const changes = db.prepare("UPDATE memory_notes SET text = ?, updated_at = ?, is_demo = 0 WHERE id = ?").run(text, Date.now(), id).changes;
      if (changes === 0) throw new PersonalError("not_found", id);
    }
  });
};

export const deleteMemory = (userId: string, ids: readonly string[]): void => {
  const items = batch(z.string().max(64), ids);
  const db = openUserDb(userId);
  transaction(db, () => {
    for (const id of items) {
      if (db.prepare("DELETE FROM memory_notes WHERE id = ?").run(id).changes === 0) throw new PersonalError("not_found", id);
    }
  });
};
