/** The card's filters over its rows, and what it tells the model about them. */
import type { CardRow } from "@/lib/import/chat/types";
import { isChosen, narrows, type Choice } from "@/lib/filters";

export const KINDS = ["all", "expense", "income", "uncategorized"] as const;
export type Kind = (typeof KINDS)[number];

export interface RowFilter {
  search: string;
  kind: Kind;
  categories: Choice;
}

export const NO_FILTER: RowFilter = { search: "", kind: "all", categories: { mode: "except", names: [] } };

/** What "without category" is called in the category choice. */
export const UNSORTED = "unsorted";

export const ofKind = (row: CardRow, kind: Kind): boolean => {
  if (kind === "all") return true;
  if (kind === "uncategorized") return row.category === null;
  // Own transfers are neither.
  if (row.category === "Internal Transfer") return false;
  return kind === "expense" ? row.amount < 0 : row.amount > 0;
};

const fold = (text: string): string => text.toLocaleLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/** By name, or by the amount as it is written or typed ("86,40", "86.4"). */
export const matchesSearch = (row: CardRow, search: string): boolean => {
  const wanted = fold(search.trim());
  if (!wanted) return true;
  if (fold(row.name).includes(wanted)) return true;
  const number = wanted.replace(/[\s−-]/g, "").replace(",", ".");
  return /^\d+(\.\d*)?$/.test(number) && Math.abs(row.amount).toFixed(2).includes(number);
};

export const filterRows = (rows: readonly CardRow[], { search, kind, categories }: RowFilter): CardRow[] =>
  rows.filter(
    (row) =>
      ofKind(row, kind) &&
      // Transfers are in no category of the tree: a choice of "only these" leaves them out.
      (row.category === "Internal Transfer" ? categories.mode === "except" : isChosen(categories, row.category ?? UNSORTED)) &&
      matchesSearch(row, search)
  );

export const isFiltered = ({ search, kind, categories }: RowFilter): boolean =>
  Boolean(search.trim()) || kind !== "all" || narrows(categories);

/** Ids listed in the model's context; past this the server's copy of the selection stands for them. */
export const CONTEXT_IDS = 200;

export const selectionText = (filter: RowFilter, rows: readonly CardRow[]): { filter: string; text: string } => {
  const parts = [
    filter.kind === "all" ? "" : `kind=${filter.kind}`,
    filter.search.trim() ? `search="${filter.search.trim().slice(0, 80)}"` : "",
    narrows(filter.categories) ? `categories ${filter.categories.mode} ${filter.categories.names.join(", ")}` : "",
  ].filter(Boolean);
  const described = parts.join("; ").slice(0, 300);
  const ids = rows.slice(0, CONTEXT_IDS).map((row) => row.id);
  return {
    filter: described,
    text:
      `In the import card the user has filtered ${rows.length} rows (${described}). ` +
      `"These" in their next message means those rows: update_import_draft {type: "selection", …}, then show_import. ` +
      `Row ids${rows.length > ids.length ? ` (first ${ids.length})` : ""}: ${ids.join(", ")}`,
  };
};
