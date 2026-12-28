/**
 * The Operations page's own filters and list, as pure functions. They are local to the page: the
 * period, accounts and categories come from the shared helpers (same parameter names), the rest is
 * read here.
 */
import { inRange, type DateRange } from "@/lib/analytics/dashboard";
import { isChosen, type Choice } from "@/lib/filters";
import { rateDate } from "@/lib/fx";
import { parseMoney } from "@/lib/money";
import { searchMatcher, type Searchable } from "@/lib/search";
import { pairTransfers, type Entry } from "@/lib/operations/transfers";
import type { BankTransaction } from "@/types/bank";

export const OPERATION_TABS = ["all", "expense", "income", "recurring"] as const;
export type OperationTab = (typeof OPERATION_TABS)[number];

export const SCOPES = ["all", "personal", "business"] as const;
export type AccountScope = (typeof SCOPES)[number];

/** What "without category" is called in the category tree and the address. */
export const UNSORTED = "unsorted";

/** What the address says besides `tab`, `q`, the period, the accounts and the categories. */
export interface ExtraFilters {
  /** Amount in the base currency, without sign; null is open. */
  min: number | null;
  max: number | null;
  scope: AccountScope;
  /** Whether transfers between own accounts are listed. */
  transfers: boolean;
}

export const DEFAULT_EXTRA: ExtraFilters = { min: null, max: null, scope: "all", transfers: true };

/** The `kind` parameter, as the shared filters write it. */
const KIND = { all: null, personal: "Personal", business: "Business" } as const;

/** What the person typed into "from" or "to"; anything that is not an amount is no limit. */
export const readAmount = (text: string | null): number | null => {
  const value = text ? parseMoney(text) : null;
  return value === null || value < 0 ? null : value;
};

export const readExtraFilters = (params: URLSearchParams): ExtraFilters => {
  const [min, max] = [readAmount(params.get("min")), readAmount(params.get("max"))];
  const swapped = min !== null && max !== null && min > max;
  return {
    min: swapped ? max : min,
    max: swapped ? min : max,
    scope: SCOPES.find((scope) => KIND[scope] === params.get("kind")) ?? "all",
    transfers: params.get("nointernal") !== "1",
  };
};

/** New values of the parameters; null takes one away (the shape of the shared query patch). */
export const extraFiltersPatch = ({ min, max, scope, transfers }: ExtraFilters): Record<string, string | null> => ({
  min: min === null ? null : String(min),
  max: max === null ? null : String(max),
  kind: KIND[scope],
  nointernal: transfers ? null : "1",
});

export interface ListQuery extends ExtraFilters {
  tab: Exclude<OperationTab, "recurring">;
  search: string;
  accounts: Choice;
  categories: Choice;
  range: DateRange;
}

export interface ListContext {
  /** Multiplier from a currency into the base currency, at the rate of the given date. */
  rateOn: (currency: string, date?: string) => number;
  categoryName: (id: string) => string;
}

export const categoryKey = (row: BankTransaction): string => (row.unsorted ? UNSORTED : row.category);

const inScope = (row: BankTransaction, scope: AccountScope): boolean =>
  scope === "all" || (row.accountKind === "Business") === (scope === "business");

/** The rows an entry is made of. */
export const rowsOf = (entry: Entry): BankTransaction[] => (entry.type === "single" ? [entry.row] : [entry.out, entry.in]);

/** The row whose date, order and amount stand for the entry: of a transfer, the money that left. */
export const mainRow = (entry: Entry): BankTransaction => (entry.type === "single" ? entry.row : entry.out);

export const isOwnTransfer = (entry: Entry): boolean => entry.type === "transfer" || entry.row.isInternalTransfer;

/**
 * The entries the list shows. `rows` are in their own currencies, with no dashboard filter applied.
 * A transfer matches when either of its sides does.
 */
export const listEntries = (rows: readonly BankTransaction[], query: ListQuery, context: ListContext): Entry[] => {
  const matches = searchMatcher(query.search, context.categoryName);
  const inPeriod = new Set(inRange([...rows], query.range).map((row) => row.id));
  return pairTransfers(rows, context.rateOn).filter((entry) => {
    const main = mainRow(entry);
    const sides = rowsOf(entry);
    if (!inPeriod.has(main.id)) return false;
    if (isOwnTransfer(entry)) {
      // Transfers are in no category of the tree: a choice of "only these" leaves them out.
      if (query.tab !== "all" || !query.transfers || query.categories.mode === "only") return false;
    } else {
      if (query.tab === "expense" && main.amount >= 0) return false;
      if (query.tab === "income" && main.amount <= 0) return false;
      if (!isChosen(query.categories, categoryKey(main))) return false;
    }
    if (!sides.some((row) => isChosen(query.accounts, row.accountId) && inScope(row, query.scope))) return false;
    const amount = Math.round(Math.abs(main.amount) * context.rateOn(main.currency, rateDate(main)) * 100) / 100;
    if (query.min !== null && amount < query.min) return false;
    if (query.max !== null && amount > query.max) return false;
    return sides.some((row) => matches(row as Searchable));
  });
};

export interface Day {
  date: string;
  entries: Entry[];
}

/** Newest day first; within a day, the newest entry first. */
export const groupByDay = (entries: readonly Entry[]): Day[] => {
  const days = new Map<string, Entry[]>();
  for (const entry of entries) {
    const date = mainRow(entry).bookingDateISO;
    const day = days.get(date);
    if (day) day.push(entry);
    else days.set(date, [entry]);
  }
  return [...days.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, list]) => ({ date, entries: list.sort((a, b) => mainRow(b).order - mainRow(a).order) }));
};
