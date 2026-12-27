/**
 * State that lives in the address: filters, tabs, the period and the open item. Pure functions; the
 * hooks that write the address are in `use-query-state.ts`. docs/REDESIGN-COMPONENTS.md lists the
 * parameter names.
 */
import { ALL, type Choice } from "@/lib/filters";

/** New values of parameters: a string, several of one name, or null to take the parameter away. */
export type QueryPatch = Record<string, string | readonly string[] | null>;

/** `current` with the patch applied, as a query string with its "?", or "" when nothing is left. */
export const patchQuery = (current: string, patch: QueryPatch): string => {
  const params = new URLSearchParams(current);
  for (const [name, value] of Object.entries(patch)) {
    params.delete(name);
    if (value === null) continue;
    for (const item of typeof value === "string" ? [value] : value) params.append(name, item);
  }
  const text = params.toString();
  return text ? `?${text}` : "";
};

/**
 * Whether closing the item opened by `name` may go back in history: only when nothing else in the
 * address changed since it was opened, or Back would undo that too.
 */
export const closesByBack = (before: string | undefined, current: string, name: string): boolean =>
  before !== undefined && patchQuery(current, { [name]: null }) === patchQuery(before, { [name]: null });

/** A value that is one of `allowed`; anything else in the address reads as `fallback`. */
export const readOption = <T extends string>(params: URLSearchParams, name: string, allowed: readonly T[], fallback: T): T =>
  allowed.find((option) => option === params.get(name)) ?? fallback;

/** The two parameter names of a choice, the same ones the dashboard's filters use. */
export const CHOICE_PARAMS = {
  accounts: { only: "account", except: "noaccount" },
  categories: { only: "only", except: "not" },
} as const;

export type ChoiceName = keyof typeof CHOICE_PARAMS;

export const readChoice = (params: URLSearchParams, name: ChoiceName): Choice => {
  const { only, except } = CHOICE_PARAMS[name];
  const kept = params.getAll(only);
  if (!kept.length && !params.getAll(except).length) return ALL;
  return { mode: kept.length ? "only" : "except", names: [...new Set((kept.length ? kept : params.getAll(except)).filter(Boolean))] };
};

export const choicePatch = (name: ChoiceName, { mode, names }: Choice): QueryPatch => {
  const { only, except } = CHOICE_PARAMS[name];
  // "Only nothing" is a choice too: an empty value says so.
  return mode === "only" ? { [only]: names.length ? names : [""], [except]: null } : { [only]: null, [except]: names.length ? names : null };
};
