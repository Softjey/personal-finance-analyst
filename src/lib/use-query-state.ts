"use client";

/** Hooks over `query-state.ts`. Writing uses the History API, which Next keeps `useSearchParams` in step with. */
import { useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import type { PeriodId } from "@/lib/analytics/dashboard";
import type { Choice } from "@/lib/filters";
import { periodPatch, readPeriod, type PeriodValue } from "@/lib/period";
import { choicePatch, closesByBack, patchQuery, readChoice, readOption, type ChoiceName, type QueryPatch } from "@/lib/query-state";

/** `push` makes a step that Back undoes; `replace` is for typing and other small changes. */
export type HistoryMode = "push" | "replace";

const OPEN = "open:";

/**
 * Our own marks of the current history entry: for each open item, the address it was opened from.
 * Next's are left out: passing them on would stop it from seeing the new address.
 */
const marks = (): Record<string, string> =>
  Object.fromEntries(Object.entries((window.history.state ?? {}) as Record<string, string>).filter(([key]) => key.startsWith(OPEN)));

const write = (patch: QueryPatch, mode: HistoryMode, mark?: string): void => {
  const { pathname, search } = window.location;
  const next = patchQuery(search, patch);
  if (next === search) return;
  const url = `${pathname}${next}`;
  if (mode === "push") window.history.pushState(mark ? { [mark]: search } : {}, "", url);
  else window.history.replaceState(marks(), "", url);
};

/** Changes several parameters at once. Always one call per action: two would make two steps for Back. */
export const useQueryPatch = (): ((patch: QueryPatch, mode?: HistoryMode) => void) =>
  useCallback((patch: QueryPatch, mode: HistoryMode = "push") => write(patch, mode), []);

export const useParams = (): URLSearchParams => {
  const query = useSearchParams().toString();
  return useMemo(() => new URLSearchParams(query), [query]);
};

/** A text parameter, such as the search box. It is replaced, not pushed, unless asked. */
export function useQueryText(name: string): [string, (value: string, mode?: HistoryMode) => void] {
  const value = useParams().get(name) ?? "";
  const set = useCallback((next: string, mode: HistoryMode = "replace") => write({ [name]: next || null }, mode), [name]);
  return [value, set];
}

/** A tab or another fixed set of values; the fallback is not written. */
export function useQueryOption<T extends string>(name: string, allowed: readonly T[], fallback: T): [T, (value: T) => void] {
  const value = readOption(useParams(), name, allowed, fallback);
  const set = useCallback((next: T) => write({ [name]: next === fallback ? null : next }, "push"), [name, fallback]);
  return [value, set];
}

export function usePeriodParam(fallback: PeriodId = "all"): [PeriodValue, (value: PeriodValue) => void] {
  const params = useParams();
  const value = useMemo(() => readPeriod(params, fallback), [params, fallback]);
  const set = useCallback((next: PeriodValue) => write(periodPatch(next, fallback), "push"), [fallback]);
  return [value, set];
}

/** The chosen accounts or categories; several edits in a row are one step for Back when `replace` is passed. */
export function useChoiceParam(name: ChoiceName): [Choice, (value: Choice, mode?: HistoryMode) => void] {
  const params = useParams();
  const value = useMemo(() => readChoice(params, name), [params, name]);
  const set = useCallback((next: Choice, mode: HistoryMode = "push") => write(choicePatch(name, next), mode), [name]);
  return [value, set];
}

/**
 * The item that is open over the page (an operation, a payment). Opening adds a history step, so Back
 * closes it, and one opened from another goes back to that one. Closing one that came with the address
 * only removes the parameter.
 */
export function useOpenParam(name: string): { id: string | null; open: (id: string) => void; close: () => void } {
  const id = useParams().get(name);
  const open = useCallback((next: string) => write({ [name]: next }, "push", `${OPEN}${name}`), [name]);
  const close = useCallback(() => {
    const before = marks()[`${OPEN}${name}`];
    if (closesByBack(before, window.location.search, name)) window.history.back();
    else write({ [name]: null }, "replace");
  }, [name]);
  return { id, open, close };
}
