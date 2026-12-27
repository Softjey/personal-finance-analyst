/** The tree of groups and their categories, its search and its ticks. */
import { ALL, isChosen, type Choice } from "@/lib/filters";
import type { Catalog } from "@/lib/personal/catalog";

export interface TreeCategory {
  id: string;
  name: string;
}

export interface TreeGroup {
  id: string;
  name: string;
  color: string;
  categories: TreeCategory[];
}

/** The id of rows without a category, for the pages that let them be filtered. */
export const UNSORTED = "unsorted";

export type Tick = "all" | "some" | "none";

/** Income first, then spending roughly by how much of a life it takes; the person's own groups before "Other". */
const ORDER = [
  "Income",
  "Housing",
  "Food & Drink",
  "Shopping",
  "Transport & Travel",
  "Bills & Utilities",
  "Software & Online",
  "Health & Wellness",
  "Education",
  "Leisure",
  "Transfers to People",
  "Investments",
  "Banking",
  "Taxes & Admin",
];

/** Own-account transfers have a switch of their own, so they are not in the tree. */
const LEFT_OUT = new Set(["Internal Transfer"]);

/** `unsorted` is the name of a last line for rows without a category; without it there is none. */
export const categoryTree = (catalog: Catalog, name: (id: string) => string, unsorted?: string): TreeGroup[] => {
  const groups = new Map<string, TreeGroup>();
  for (const category of catalog.categories) {
    if (category.removed || category.hidden || LEFT_OUT.has(category.id)) continue;
    // Money that came in for no known reason belongs under income.
    const id = category.id === "Other Income" && category.group === "Other Income" ? "Income" : category.group;
    let group = groups.get(id);
    if (!group) {
      group = { id, name: name(id), color: catalog.color(id), categories: [] };
      groups.set(id, group);
    }
    group.categories.push({ id: category.id, name: name(category.id) });
  }
  const place = (id: string) => (id === "Other" ? ORDER.length + 1 : ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length);
  const tree = [...groups.values()].sort((a, b) => place(a.id) - place(b.id));
  if (unsorted) tree.push({ id: UNSORTED, name: unsorted, color: "var(--warn-ink)", categories: [{ id: UNSORTED, name: unsorted }] });
  return tree;
};

const fold = (text: string): string => text.toLocaleLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/** Groups with a match: a group whose own name matches keeps every category, another only the matching ones. */
export const searchTree = (tree: readonly TreeGroup[], query: string): TreeGroup[] => {
  const wanted = fold(query.trim());
  if (!wanted) return [...tree];
  return tree.flatMap((group) => {
    if (fold(group.name).includes(wanted)) return [group];
    const categories = group.categories.filter((category) => fold(category.name).includes(wanted));
    return categories.length ? [{ ...group, categories }] : [];
  });
};

export const tickOf = (choice: Choice, ids: readonly string[]): Tick => {
  const chosen = ids.filter((id) => isChosen(choice, id)).length;
  return chosen === 0 ? "none" : chosen === ids.length ? "all" : "some";
};

/** The choice with these categories ticked or not; the others stay as they were. */
export const setTicks = (choice: Choice, ids: readonly string[], on: boolean): Choice => {
  // "only" lists what is ticked, "except" what is not.
  const listed = choice.mode === "only" ? on : !on;
  const names = listed ? [...new Set([...choice.names, ...ids])] : choice.names.filter((id) => !ids.includes(id));
  return { mode: choice.mode, names };
};

export const allTicked = (): Choice => ALL;
export const noneTicked = (): Choice => ({ mode: "only", names: [] });
