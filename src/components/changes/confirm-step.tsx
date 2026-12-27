"use client";

/** The person's "yes" to a step the chat proposed; the server runs the call it stored then. */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Chips } from "@/components/bits";
import { send } from "@/components/settings/api";
import { Button } from "@/components/ui/button";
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
    <div className="my-1 flex flex-col gap-2 rounded-xl border border-line-soft p-3" role="group" aria-label={t("changes.confirm.title")}>
      <strong>{t("changes.confirm.title")}</strong>
      {summary && <p>{summary}</p>}
      {state === "ask" || state === "busy" ? (
        <Chips>
          <Button variant="default" disabled={state === "busy"} onClick={() => void confirm()}>
            {t("changes.confirm.yes")}
          </Button>
          <Button disabled={state === "busy"} onClick={() => setState("cancelled")}>
            {t("settings.cancel")}
          </Button>
        </Chips>
      ) : (
        <p className={state === "failed" || state === "expired" ? "text-bad" : "text-ui text-muted-foreground"} role="status">
          {t(`changes.confirm.${state}`)}
        </p>
      )}
    </div>
  );
}
