"use client";

/** Calls to the import routes. A lost connection or a hung server is `status: 0`. */
import type { DraftPage, ImportRecord } from "@/lib/import/service";

export interface Reply<T> {
  status: number;
  data?: T;
  error?: string;
}

const TIMEOUT_MS = 60_000;

export const call = async <T>(method: "GET" | "POST" | "PATCH" | "DELETE", url: string, body?: unknown): Promise<Reply<T>> => {
  try {
    const response = await fetch(url, {
      method,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
      ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    });
    const data = (await response.json()) as T & { error?: string };
    return response.ok ? { status: response.status, data } : { status: response.status, error: data.error ?? "failed" };
  } catch {
    return { status: 0, error: "offline" };
  }
};

export const draftUrl = (draftId: string): string => `/api/import/drafts/${encodeURIComponent(draftId)}`;

export interface Query {
  filter: "all" | "uncategorized" | "internal" | "excluded" | "attention";
  account: string;
  search: string;
  offset: number;
  limit: number;
}

export const fetchPage = (draftId: string, query: Partial<Query>): Promise<Reply<DraftPage>> => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value !== "" && value !== undefined) params.set(key, String(value));
  return call<DraftPage>("GET", `${draftUrl(draftId)}?${params}`);
};

const findImport = async (draftId: string): Promise<ImportRecord | undefined> => {
  const history = await call<{ imports: ImportRecord[] }>("GET", "/api/import/imports");
  return history.data?.imports.find((item) => item.id === draftId);
};

/**
 * One read of a review. A confirmed or undone import is found in the history, so its draft, which is
 * gone, is never requested: not when the review is first opened, and not once it already shows the
 * result (`saved`), which is only checked in case the import was undone since.
 */
export const readReview = async (
  draftId: string,
  query: Partial<Query>,
  { first, saved }: { first: boolean; saved: boolean }
): Promise<{ ended: ImportRecord } | { reply: Reply<DraftPage> } | null> => {
  if (first || saved) {
    const ended = await findImport(draftId);
    if (ended) return { ended };
  }
  return saved ? null : { reply: await fetchPage(draftId, query) };
};
