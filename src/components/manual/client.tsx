"use client";

/** Calling the edit routes, and the one-line notice with Undo that follows a change. */
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useI18n } from "@/lib/i18n-context";

export interface Result {
  ok: boolean;
  error?: string;
  id?: string;
  undo?: string;
  count?: number;
}

export const send = async (method: "POST" | "PATCH" | "DELETE", url: string, body?: unknown): Promise<Result> => {
  try {
    const response = await fetch(url, {
      method,
      ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    });
    const data = (await response.json()) as Result;
    return { ...data, ok: response.ok };
  } catch {
    return { ok: false, error: "failed" };
  }
};

interface Notice {
  text: string;
  bad?: boolean;
  actions?: { label: string; run: () => void }[];
}

// Outside React, so it survives the dashboard remounting after the first or last account changes.
let notice: Notice | null = null;
const listeners = new Set<() => void>();
export const showNotice = (next: Notice | null): void => {
  notice = next;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Sends a change, re-reads the data and reports what happened. */
export function useChange() {
  const router = useRouter();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);

  const undo = useCallback(
    async (token: string) => {
      const result = await send("POST", "/api/transactions/undo", { token });
      showNotice(result.ok ? { text: t("edit.undone") } : { text: t("edit.undoFailed"), bad: true });
      router.refresh();
    },
    [router, t]
  );

  const change = useCallback(
    async (
      run: () => Promise<Result>,
      done?: (result: Result) => string,
      extra: Notice["actions"] = []
    ): Promise<boolean> => {
      setBusy(true);
      const result = await run();
      setBusy(false);
      if (!result.ok) {
        const key = result.error === "demo_data" ? "edit.demoBody" : "edit.failed";
        showNotice({ text: t(key), bad: true });
        return false;
      }
      if (done) {
        const token = result.undo;
        showNotice({
          text: done(result),
          actions: [...extra, ...(token ? [{ label: t("edit.undo"), run: () => void undo(token) }] : [])],
        });
      }
      router.refresh();
      return true;
    },
    [router, t, undo]
  );

  return { change, busy };
}

export function Notices() {
  const { t } = useI18n();
  const current = useSyncExternalStore(subscribe, () => notice, () => null);

  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(() => showNotice(null), current.actions?.length ? 15_000 : 5000);
    return () => clearTimeout(timer);
  }, [current]);

  return (
    <div className="notice-area" role="status" aria-live="polite">
      {current && (
        <div className={`notice ${current.bad ? "bad" : ""}`}>
          <span>{current.text}</span>
          {current.actions?.map((action) => (
            <button
              key={action.label}
              type="button"
              className="btn"
              onClick={() => {
                showNotice(null);
                action.run();
              }}
            >
              {action.label}
            </button>
          ))}
          <button type="button" className="icon-btn" aria-label={t("edit.close")} onClick={() => showNotice(null)}>
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
