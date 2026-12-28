/** What the dashboard is filtered by, and how that is written in the address so it can be bookmarked. */
import { monthOfPeriod, PERIOD_OPTIONS, type PeriodId } from "@/lib/analytics/dashboard";

/**
 * A choice among categories or accounts: `except []` is all of them, `only []` none. New ones join the
 * former and stay out of the latter.
 */
export interface Choice {
  mode: "only" | "except";
  names: string[];
}

export const ALL: Choice = { mode: "except", names: [] };

export const isChosen = ({ mode, names }: Choice, name: string): boolean => names.includes(name) === (mode === "only");

export const narrows = ({ mode, names }: Choice): boolean => mode === "only" || names.length > 0;

export interface Filters {
  period: PeriodId;
  from: string;
  to: string;
  /** By account id. */
  accounts: Choice;
  kind: string;
  currency: string;
  categories: Choice;
  search: string;
  excludeTransfers: boolean;
  planned: boolean;
  /** These three: null is what the person saved in settings (lib/settings/capital.ts). */
  investments: boolean | null;
  debts: boolean | null;
  deposits: boolean | null;
  taxes: boolean;
}

export const DEFAULT_FILTERS: Filters = {
  period: "all",
  from: "",
  to: "",
  accounts: ALL,
  kind: "all",
  currency: "all",
  categories: ALL,
  search: "",
  excludeTransfers: true,
  planned: false,
  investments: null,
  debts: null,
  deposits: null,
  taxes: false,
};

const TOGGLES = ["excludeTransfers", "planned", "investments", "debts", "deposits", "taxes"] as const;
const TOGGLE_PARAMS: Record<(typeof TOGGLES)[number], string> = {
  excludeTransfers: "nointernal",
  planned: "planned",
  investments: "investments",
  debts: "debts",
  deposits: "deposits",
  taxes: "taxes",
};

const OWN_PARAMS = ["period", "from", "to", "account", "noaccount", "kind", "currency", "only", "not", "q", ...Object.values(TOGGLE_PARAMS)];

/** The query string for these filters; parameters that are not filters are kept as they are. */
export const filterQuery = (filters: Filters, current = ""): string => {
  const params = new URLSearchParams(current);
  for (const name of OWN_PARAMS) params.delete(name);
  if (filters.period !== "all") params.set("period", filters.period);
  if (filters.period === "custom") {
    if (filters.from) params.set("from", filters.from);
    if (filters.to) params.set("to", filters.to);
  }
  const choose = ({ mode, names }: Choice, only: string, except: string) => {
    // "Only nothing" is a filter too: an empty value says so.
    if (mode === "only") for (const name of names.length ? names : [""]) params.append(only, name);
    else for (const name of names) params.append(except, name);
  };
  choose(filters.accounts, "account", "noaccount");
  if (filters.kind !== "all") params.set("kind", filters.kind);
  if (filters.currency !== "all") params.set("currency", filters.currency);
  choose(filters.categories, "only", "not");
  if (filters.search) params.set("q", filters.search);
  for (const key of TOGGLES) {
    if (filters[key] !== null && filters[key] !== DEFAULT_FILTERS[key]) params.set(TOGGLE_PARAMS[key], filters[key] ? "1" : "0");
  }
  const text = params.toString();
  return text ? `?${text}` : "";
};

const day = (value: string | null): string => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) ? value : "");

/** Anything in the address that makes no sense is read as "not filtered". */
export const parseFilters = (query: string): Filters => {
  const params = new URLSearchParams(query);
  const asked = params.get("period") ?? "";
  const period: PeriodId = monthOfPeriod(asked)
    ? (asked as PeriodId)
    : (PERIOD_OPTIONS.find((option) => option.id === asked)?.id ?? "all");
  const choice = (only: string, except: string): Choice => {
    const kept = params.getAll(only);
    return { mode: kept.length ? "only" : "except", names: [...new Set((kept.length ? kept : params.getAll(except)).filter(Boolean))] };
  };
  const stated = (key: (typeof TOGGLES)[number]): boolean | null => {
    const value = params.get(TOGGLE_PARAMS[key]);
    return value === "1" ? true : value === "0" ? false : null;
  };
  const toggle = (key: "excludeTransfers" | "planned" | "taxes"): boolean => stated(key) ?? DEFAULT_FILTERS[key];
  return {
    period,
    from: day(params.get("from")),
    to: day(params.get("to")),
    accounts: choice("account", "noaccount"),
    kind: params.get("kind") ?? "all",
    currency: params.get("currency") ?? "all",
    categories: choice("only", "not"),
    search: (params.get("q") ?? "").slice(0, 200),
    excludeTransfers: toggle("excludeTransfers"),
    planned: toggle("planned"),
    investments: stated("investments"),
    debts: stated("debts"),
    deposits: stated("deposits"),
    taxes: toggle("taxes"),
  };
};
