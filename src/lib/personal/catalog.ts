/**
 * The categories and groups of one person: the built-in list with their changes on top. Pure, so the
 * server (dataset, tools) and the browser (charts, pickers) read the same thing. Ids never change;
 * built-in ids are the English names, custom ones are opaque.
 */
import { CATEGORY_COLORS, CATEGORY_GROUPS, FALLBACK_PALETTE, GROUP_COLORS, groupOf as builtInGroupOf } from "@/lib/categories";
import type { CatalogData, CategoryInfo, GroupInfo } from "./types";

/** Always present: the app needs somewhere to put rows it cannot classify. */
export const PROTECTED_CATEGORIES: ReadonlySet<string> = new Set(["Internal Transfer", "Other Expense", "Other Income"]);

export interface CategoryOverride {
  id: string;
  name: string | null;
  group: string | null;
  color: string | null;
  hidden: boolean;
  replacedBy: string | null;
  removed: boolean;
}

export interface GroupOverride {
  id: string;
  name: string | null;
  color: string | null;
  removed: boolean;
}

export const BUILT_IN_CATEGORIES = Object.keys(CATEGORY_COLORS);
export const BUILT_IN_GROUPS = [...new Set(BUILT_IN_CATEGORIES.map(builtInGroupOf))];

const paletteFor = (id: string): string => {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return FALLBACK_PALETTE[hash % FALLBACK_PALETTE.length];
};

/** The built-in list with the person's changes applied. Custom rows keep the order they were given in. */
export const buildCatalogData = (categories: readonly CategoryOverride[] = [], groups: readonly GroupOverride[] = []): CatalogData => {
  const groupChanges = new Map(groups.map((group) => [group.id, group]));
  const groupList: GroupInfo[] = [];
  for (const id of BUILT_IN_GROUPS) {
    const change = groupChanges.get(id);
    if (change?.removed) continue;
    groupList.push({
      id,
      name: change?.name ?? null,
      color: change?.color ?? (GROUP_COLORS as Record<string, string>)[id] ?? (CATEGORY_COLORS as Record<string, string>)[id],
      builtIn: true,
    });
  }
  for (const group of groups) {
    if (BUILT_IN_GROUPS.includes(group.id) || group.removed) continue;
    groupList.push({ id: group.id, name: group.name, color: group.color ?? paletteFor(group.id), builtIn: false });
  }
  const knownGroups = new Set(groupList.map((group) => group.id));

  const changes = new Map(categories.map((category) => [category.id, category]));
  const list: CategoryInfo[] = [];
  const add = (id: string, change: CategoryOverride | undefined, builtIn: boolean) => {
    const base = builtIn ? builtInGroupOf(id) : id;
    let group = change?.group ?? base;
    // A group that was removed since: built-ins go home, custom ones stand alone.
    if (group !== id && !knownGroups.has(group)) group = knownGroups.has(base) ? base : id;
    list.push({
      id,
      name: change?.name ?? null,
      color: change?.color ?? (CATEGORY_COLORS as Record<string, string>)[id] ?? paletteFor(id),
      group,
      hidden: change?.hidden ?? false,
      replacedBy: change?.replacedBy ?? null,
      builtIn,
      removed: change?.removed ?? false,
    });
  };
  for (const id of BUILT_IN_CATEGORIES) add(id, changes.get(id), true);
  for (const category of categories) if (!(category.id in CATEGORY_COLORS)) add(category.id, category, false);
  return { categories: list, groups: groupList };
};

export interface Catalog extends CatalogData {
  get(id: string): CategoryInfo | undefined;
  group(id: string): GroupInfo | undefined;
  /** The person's own name for a category or group id, or null when the built-in name applies. */
  customName(id: string): string | null;
  /** Colour of a category or group id. */
  color(id: string, index?: number): string;
  /** The group of a category; a group id (or anything unknown) is its own. */
  groupOf(id: string): string;
  /** The category a stored one shows as: hidden categories with a replacement follow it. */
  resolve(id: string, amount: number): string;
  /** A category id from an id or a (custom or English) name; undefined when there is none. */
  find(idOrName: string): string | undefined;
}

export const createCatalog = (data: CatalogData = buildCatalogData()): Catalog => {
  const categories = new Map(data.categories.map((category) => [category.id, category]));
  const groups = new Map(data.groups.map((group) => [group.id, group]));
  const names = new Map<string, string>();
  for (const category of data.categories) {
    if (category.removed) continue;
    if (category.name) names.set(category.name.toLowerCase(), category.id);
    names.set(category.id.toLowerCase(), category.id);
  }
  const fallback = (amount: number) => (amount > 0 ? "Other Income" : "Other Expense");

  return {
    ...data,
    get: (id) => categories.get(id),
    group: (id) => groups.get(id),
    customName: (id) => categories.get(id)?.name ?? groups.get(id)?.name ?? null,
    color: (id, index = 0) =>
      categories.get(id)?.color ?? groups.get(id)?.color ?? FALLBACK_PALETTE[index % FALLBACK_PALETTE.length],
    groupOf: (id) => categories.get(id)?.group ?? (CATEGORY_GROUPS as Record<string, string | undefined>)[id] ?? id,
    resolve: (id, amount) => {
      let current = id;
      // A replacement can itself be replaced; the guard stops a loop from a hand-edited file.
      for (let step = 0; step < 10; step += 1) {
        const info = categories.get(current);
        if (!info) return fallback(amount);
        if (!info.replacedBy) return info.removed ? fallback(amount) : current;
        current = info.replacedBy;
      }
      return fallback(amount);
    },
    find: (idOrName) => (categories.has(idOrName) && !categories.get(idOrName)!.removed ? idOrName : names.get(idOrName.trim().toLowerCase())),
  };
};
