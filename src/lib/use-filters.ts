"use client";

/**
 * The filters, kept in the address: a filtered view can be bookmarked and Back undoes a choice.
 * The state is the source of truth, as links between the pages carry no query.
 */
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { filterQuery, parseFilters, type Filters } from "@/lib/filters";

/**
 * The pages that still show the shared filter bar: only their address carries these filters. A page
 * with filters of its own (a redesigned one) is left alone.
 */
const filteredPages = new Set<string>();

/** Called by the temporary frame of a page that shows the shared filters (components/legacy). */
export function useLegacyFilterSync(): void {
  const pathname = usePathname();
  // A child's effect runs before the provider's, so the page is known when its address is written.
  useEffect(() => {
    filteredPages.add(pathname);
    return () => void filteredPages.delete(pathname);
  }, [pathname]);
}
/** Several edits in a row of one of these are one step for Back. */
const COALESCED = new Set<keyof Filters>(["categories", "accounts", "search", "from", "to"]);

export function useFilterState() {
  const query = useSearchParams()?.toString() ?? "";
  const pathname = usePathname();
  const [filters, setFilters] = useState<Filters>(() => parseFilters(query));
  const history = useRef<"push" | "replace">("replace");
  const lastKey = useRef<keyof Filters | null>(null);
  const lastPage = useRef<string | null>(null);
  const jumping = useRef(false);

  const update = useCallback((patch: Partial<Filters>, mode: "push" | "replace" = "push") => {
    const key = Object.keys(patch)[0] as keyof Filters;
    history.current = mode === "push" && !(COALESCED.has(key) && lastKey.current === key) ? "push" : "replace";
    lastKey.current = key;
    setFilters((current) => ({ ...current, ...patch }));
  }, []);

  /** The address of `page` with these changes, for a link that opens it filtered. */
  const jump = useCallback(
    (page: string, patch: Partial<Filters>): string => {
      jumping.current = true;
      lastKey.current = null;
      const next = { ...filters, ...patch };
      setFilters(next);
      return `${page}${filterQuery(next)}`;
    },
    [filters]
  );

  useEffect(() => {
    const page = window.location.pathname;
    if (!filteredPages.has(page)) {
      lastPage.current = page;
      return;
    }
    const samePage = lastPage.current === page;
    // The link being followed already carries the new filters; this page's address stays as it was.
    if (jumping.current && samePage) return;
    jumping.current = false;
    lastPage.current = page;
    const next = filterQuery(filters, window.location.search);
    if (next !== window.location.search) {
      window.history[samePage && history.current === "push" ? "pushState" : "replaceState"](null, "", `${page}${next}`);
    }
    history.current = "replace";
  }, [filters, pathname]);

  useEffect(() => {
    const restore = () => {
      if (!filteredPages.has(window.location.pathname)) return;
      history.current = "replace";
      lastKey.current = null;
      setFilters(parseFilters(window.location.search));
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);

  return { filters, update, jump };
}
