"use client";

/** The person's "yes" to a step the chat proposed; the server runs the call it stored then. */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { send } from "@/components/settings/api";
import { useI18n } from "@/lib/i18n-context";
import type { Counts } from "@/lib/history";
import { describeCounts } from "./counts";

export function ConfirmStep({ id, counts }: { id: string; counts?: Counts }) {
  const { t } = useI18n();
  const router = useRouter();
  const [state, setState] = useState<"ask" | "busy" | "done" | "cancelled" | "expired" | "failed">("ask");

  const confirm = async () => {
    setState("busy");
    const { status, body } = await send("/api/changes/confirm", "POST", { id });
    if (status === 200 && body.ok !== false) {
      setState("done");
      router.refresh();
    } else setState(body.error === "expired" ? "expired" : "failed");
  };

  const summary = counts ? describeCounts(t, counts) : "";

  return (
    <div className="chat-confirm" role="group" aria-label={t("changes.confirm.title")}>
      <strong>{t("changes.confirm.title")}</strong>
      {summary && <p>{summary}</p>}
      {state === "ask" || state === "busy" ? (
        <div className="chips">
          <button type="button" className="btn primary" disabled={state === "busy"} onClick={() => void confirm()}>
            {t("changes.confirm.yes")}
          </button>
          <button type="button" className="btn" disabled={state === "busy"} onClick={() => setState("cancelled")}>
            {t("settings.cancel")}
          </button>
        </div>
      ) : (
        <p className={state === "failed" || state === "expired" ? "negative" : "sub"} role="status">
          {t(`changes.confirm.${state}`)}
        </p>
      )}
    </div>
  );
}
