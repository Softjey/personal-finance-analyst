"use client";

/** Calling the edit routes, and the one-line notice with Undo that follows a change. */
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useAccount } from "@/lib/account-context";
import { signInHref } from "@/lib/demo/start";
import { useI18n } from "@/lib/i18n-context";
import { CloseIcon } from "@/components/icons";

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
        if (result.error === "sign_in_required") {
          window.location.assign(signInHref(window.location.pathname + window.location.search, "signin"));
          return false;
        }
        const keys: Record<string, string> = {
          demo_data: "edit.demoBody",
          not_found: "edit.gone",
          rate_limited: "edit.rateLimited",
          limit: "edit.limit",
          invalid: "rules.error.invalid",
          duplicate: "rules.error.duplicate",
          protected: "rules.error.protected",
        };
        showNotice({ text: t(keys[result.error ?? ""] ?? "edit.failed"), bad: true });
        // Already removed in another tab: show what is there now.
        if (result.error === "not_found") router.refresh();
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

/**
 * Wraps what changes stored entries. Without an account the server refuses it, so say that at once,
 * not after the form is filled in.
 */
export function useAccountOnly(): (act: () => void) => void {
  const router = useRouter();
  const { t } = useI18n();
  const { signedIn } = useAccount();
  return (act) => {
    if (signedIn) return act();
    const back = window.location.pathname + window.location.search;
    showNotice({
      text: t("edit.needsAccount"),
      actions: [{ label: t("account.guest.button"), run: () => router.push(signInHref(back, "signup")) }],
    });
  };
}

export function Notices() {
  const { t } = useI18n();
  const current = useSyncExternalStore(subscribe, () => notice, () => null);
  // Held while the pointer or the keyboard is on it, so Undo does not vanish from under them.
  const [heldNotice, setHeld] = useState<Notice | null>(null);
  const held = heldNotice !== null && heldNotice === current;
  const area = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!current || held) return;
    const timer = setTimeout(() => showNotice(null), current.actions?.length ? 15_000 : 5000);
    return () => clearTimeout(timer);
  }, [current, held]);

  // When the change removed what had the focus (a deleted row), go on from the notice: tabbing to it
  // from the top of a long page would take longer than it stays.
  useEffect(() => {
    if (!current) return;
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === document.body) area.current?.querySelector("button")?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [current]);

  return (
    <div
      ref={area}
      className="notice-area"
      role="status"
      aria-live="polite"
      onPointerEnter={() => setHeld(current)}
      onPointerLeave={() => setHeld(null)}
      onFocus={() => setHeld(current)}
      onBlur={() => setHeld(null)}
    >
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
            <CloseIcon />
          </button>
        </div>
      )}
    </div>
  );
}
