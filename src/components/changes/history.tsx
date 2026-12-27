"use client";

/** "History of changes" and "Delete all transactions" on the settings page. */
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Chips } from "@/components/bits";
import { errorKey, send } from "@/components/settings/api";
import { cardTitle, note, settingsCard } from "@/components/settings/styles";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useI18n } from "@/lib/i18n-context";
import { LANG_LOCALE } from "@/lib/i18n";
import type { Change } from "@/lib/history";
import { describeCounts } from "./counts";

const ACTIONS = ["delete", "delete_everything", "save", "save_transactions", "undo", "undo_import", "import"];

/** A button that asks once more before it does something. */
function Sure({ label, question, danger, disabled, onYes }: { label: string; question: string; danger?: boolean; disabled: boolean; onYes: () => void }) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <div>
        <Button variant={danger ? "destructive" : "outline"} disabled={disabled} onClick={() => setAsking(true)}>
          {label}
        </Button>
      </div>
    );
  }
  return (
    <div role="alert">
      <p>{question}</p>
      <Chips>
        <Button
          variant="destructive"
          onClick={() => {
            setAsking(false);
            onYes();
          }}
        >
          {label}
        </Button>
        <Button autoFocus onClick={() => setAsking(false)}>
          {t("settings.cancel")}
        </Button>
      </Chips>
    </div>
  );
}

export function ChangeHistory() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const [changes, setChanges] = useState<Change[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  /** The change whose undo met later changes. */
  const [conflict, setConflict] = useState<{ id: string; count: number } | null>(null);

  const load = useCallback(
    () =>
      fetch("/api/changes", { cache: "no-store" })
        .then((response) => response.json() as Promise<{ changes?: Change[] }>)
        .then(
          (body) => setChanges(body.changes ?? []),
          () => setMessage(t("settings.error"))
        ),
    [t]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (url: string, method: "POST" | "DELETE", body?: object) => {
    setBusy(true);
    setMessage(null);
    setConflict(null);
    const response = await send(url, method, body);
    setBusy(false);
    await load();
    router.refresh();
    if (response.status !== 200) setMessage(t(errorKey(response.status)));
    return response;
  };

  const undo = async (id: string, skipConflicts = false) => {
    const { status, body } = await act("/api/changes/undo", "POST", { id, skipConflicts });
    if (status !== 200) return;
    if (body.ok !== false) return setMessage(t("changes.undone"));
    if (body.error === "conflict") return setConflict({ id, count: Number(body.conflicts) });
    setMessage(t("changes.gone"));
  };

  const removeAll = async () => {
    const { status, body } = await act("/api/changes/delete", "POST", { ids: "all" });
    if (status !== 200) return;
    setMessage(body.ok === false ? t("changes.full") : t("changes.deletedAll", { count: Number(body.deleted) }));
  };

  const date = new Intl.DateTimeFormat(LANG_LOCALE[lang], { dateStyle: "medium", timeStyle: "short" });
  const actionOf = (change: Change) => {
    const action = change.action.split(":")[0];
    return t(`changes.action.${ACTIONS.includes(action) ? action : "other"}`);
  };

  return (
    <Card className={settingsCard} id="history">
      <h2 className={cardTitle}>{t("changes.title")}</h2>
      <p className={note}>{t("changes.body")}</p>
      {message && <p role="status">{message}</p>}
      {changes?.length === 0 && <p className={note}>{t("changes.empty")}</p>}
      {changes && changes.length > 0 && (
        <ul className="max-h-[420px] overflow-auto">
          {changes.map((change) => (
            <li key={change.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft py-2.5">
              <div className="flex min-w-0 flex-col">
                <strong>{actionOf(change)}</strong>
                <span className={note}>
                  {date.format(change.createdAt)} · {t(`changes.source.${change.source}`)}
                </span>
                <span className={note}>{describeCounts(t, change.counts)}</span>
              </div>
              {change.undoneAt ? (
                <span className={note}>{t("changes.wasUndone")}</span>
              ) : (
                <Button disabled={busy} aria-label={`${t("changes.undo")}: ${actionOf(change)}, ${date.format(change.createdAt)}`} onClick={() => void undo(change.id)}>
                  {t("changes.undo")}
                </Button>
              )}
              {conflict?.id === change.id && (
                <div role="alert">
                  <p>{t("changes.conflict", { count: conflict.count })}</p>
                  <Button disabled={busy} onClick={() => void undo(change.id, true)}>
                    {t("changes.undoRest")}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {changes && changes.length > 0 && (
        <Sure label={t("changes.clear")} question={t("changes.clearQuestion")} disabled={busy} onYes={() => void act("/api/changes", "DELETE")} />
      )}
      <Sure label={t("changes.deleteAll")} question={t("changes.deleteAllQuestion")} danger disabled={busy} onYes={() => void removeAll()} />
    </Card>
  );
}
