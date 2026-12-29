"use client";

/** The three ways to delete, from the mildest: the operations, all data, the account with everything. */
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { dangerButton, dialogSm, field } from "@/components/automation/ui";
import { dialogButton, ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
import { errorKey, reloadHome, send } from "./api";
import { ActionRow, Group } from "./rows";
import { dialogLabel, note } from "./styles";

export function DeleteGroup() {
  const { t } = useI18n();
  const [dialog, setDialog] = useState<"operations" | "data" | "account" | null>(null);
  const close = () => setDialog(null);
  return (
    <>
      <Group>
        <ActionRow label={t("settings.ops.title")} hint={t("settings.ops.hint")} onClick={() => setDialog("operations")} />
        <ActionRow danger label={t("settings.wipe.title")} hint={t("settings.wipe.hint")} onClick={() => setDialog("data")} />
        <ActionRow danger label={t("settings.delete.title")} hint={t("settings.delete.hint")} onClick={() => setDialog("account")} />
      </Group>
      {dialog === "operations" && <DeleteOperations onClose={close} />}
      {dialog === "data" && (
        <TypedDelete url="/api/account/data" title="settings.wipe.title" body="settings.wipe.body" button="settings.wipe.title" onClose={close} />
      )}
      {dialog === "account" && (
        <TypedDelete url="/api/account" title="settings.delete.title" body="settings.delete.body" button="settings.delete.button" onClose={close} />
      )}
    </>
  );
}

/** One change in the history, so the assistant can still bring the operations back. */
function DeleteOperations({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [deleted, setDeleted] = useState<number | null>(null);
  const [full, setFull] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async (forget: boolean) => {
    setBusy(true);
    setError(null);
    if (forget) {
      const cleared = await send("/api/changes", "DELETE");
      if (cleared.status !== 200) {
        setBusy(false);
        return setError(errorKey(cleared.status));
      }
    }
    const { status, body } = await send("/api/changes/delete", "POST", { ids: "all" });
    setBusy(false);
    if (status !== 200) return setError(errorKey(status));
    if (body.error === "history_full") return setFull(true);
    if (body.ok === false) return setError("settings.error");
    setFull(false);
    setDeleted(Number(body.deleted));
    router.refresh();
  };

  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("settings.ops.title")}
      className={dialogSm}
      footer={
        deleted === null ? (
          <>
            <Button className={dialogButton} onClick={onClose}>
              {t("settings.cancel")}
            </Button>
            <Button variant="destructive" className={dialogButton} disabled={busy} onClick={() => void remove(full)}>
              {t(full ? "settings.ops.forget" : "settings.ops.confirm")}
            </Button>
          </>
        ) : (
          <Button variant="default" className={dialogButton} onClick={onClose}>
            {t("menu.done")}
          </Button>
        )
      }
    >
      {deleted === null ? (
        <p className={note}>{t(full ? "settings.ops.full" : "settings.ops.question")}</p>
      ) : (
        <p role="status">{t("settings.ops.done", { count: deleted })}</p>
      )}
      {error && (
        <p className="text-bad" role="alert">
          {t(error)}
        </p>
      )}
    </ResponsiveDialog>
  );
}

/** What cannot be undone asks for the word to be typed, and offers a copy first. */
function TypedDelete({ url, title, body, button, onClose }: { url: string; title: string; body: string; button: string; onClose: () => void }) {
  const { t } = useI18n();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const word = t("settings.delete.word");
  const confirmed = typed.trim().toUpperCase() === word;

  const remove = async (event: FormEvent) => {
    event.preventDefault();
    if (!confirmed || busy) return;
    setBusy(true);
    const { status } = await send(url, "DELETE", { confirm: url === "/api/account" ? "delete" : typed });
    if (status === 200) return reloadHome();
    setBusy(false);
    setError(errorKey(status));
  };

  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t(title)}
      className={dialogSm}
    >
      <p className={note}>{t(body)}</p>
      <a className="self-start text-ui font-semibold text-primary" href="/api/account/export?format=json" download>
        {t("settings.export.json")}
      </a>
      <form className="flex flex-col gap-3.5" onSubmit={(event) => void remove(event)}>
        <label className={dialogLabel}>
          {t("settings.delete.label", { word })}
          <input className={cn(field, "font-normal")} autoComplete="off" value={typed} onChange={(event) => setTyped(event.target.value)} />
        </label>
        {error && (
          <p className="text-bad" role="alert">
            {t(error)}
          </p>
        )}
        <button type="submit" className={dangerButton} disabled={!confirmed || busy}>
          {t(button)}
        </button>
      </form>
    </ResponsiveDialog>
  );
}
