"use client";

/** The notes every assistant reads before answering: add, edit in place, delete. */
import { PencilIcon, XIcon } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/lib/i18n-context";
import type { MemoryNote } from "@/lib/personal/types";

const icon = "size-8 flex-none rounded-lg text-muted-foreground";

export function MemoryPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <ResponsiveDialog variant="panel" className="md:w-[min(400px,100vw)]" title={t("asst.memory.title")} open={open} onOpenChange={(next) => !next && onClose()}>
      <Notes />
    </ResponsiveDialog>
  );
}

function Notes() {
  const { t } = useI18n();
  const [notes, setNotes] = useState<MemoryNote[] | null>(null);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await fetch("/api/memory").catch(() => null);
    const body = response?.ok ? ((await response.json().catch(() => null)) as { memory?: MemoryNote[] } | null) : null;
    if (body?.memory) setNotes(body.memory);
    else setError("asst.memory.failed");
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set only after the response
    void load();
  }, [load]);

  const change = async (body: unknown): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const response = await fetch("/api/personal", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ change: body }),
    }).catch(() => null);
    if (response?.ok) await load();
    else setError(response?.status === 409 ? "asst.memory.full" : "asst.memory.failed");
    setBusy(false);
    return Boolean(response?.ok);
  };

  const add = (event: FormEvent) => {
    event.preventDefault();
    const value = text.trim();
    if (value && !busy) void change({ type: "memory.add", texts: [value] }).then((ok) => ok && setText(""));
  };

  return (
    <>
      <form onSubmit={add} className="flex flex-none gap-2">
        <Input className="h-11 min-w-0 flex-1 rounded-[10px]" maxLength={500} value={text} onChange={(event) => setText(event.target.value)} placeholder={t("asst.memory.placeholder")} aria-label={t("asst.memory.new")} />
        <Button type="submit" variant="default" className="h-11 flex-none rounded-[10px] px-4 text-sm disabled:opacity-100" disabled={busy || !text.trim()}>
          {t("asst.memory.add")}
        </Button>
      </form>
      {error && (
        <p className="text-ui text-bad" role="alert">
          {t(error)}
        </p>
      )}
      {notes && !notes.length && <p className="text-ui text-muted-foreground">{t("asst.memory.empty")}</p>}
      <ul className="flex flex-col gap-2">
        {notes?.map((note) =>
          editing?.id === note.id ? (
            <li key={note.id} className="flex flex-col gap-2 rounded-xl bg-muted p-2">
              <Textarea autoFocus rows={2} maxLength={500} className="rounded-lg border-2 border-primary bg-card leading-normal" aria-label={t("asst.memory.text")} value={editing.text} onChange={(event) => setEditing({ id: note.id, text: event.target.value })} />
              <div className="flex gap-2">
                <Button variant="default" className="h-9 px-4 text-ui" disabled={busy || !editing.text.trim()} onClick={() => void change({ type: "memory.update", items: [{ id: note.id, text: editing.text }] }).then((ok) => ok && setEditing(null))}>
                  {t("asst.save")}
                </Button>
                <Button className="h-9 px-4 text-ui text-foreground" onClick={() => setEditing(null)}>{t("asst.cancel")}</Button>
              </div>
            </li>
          ) : (
            <li key={note.id} className="flex items-center gap-0.5 rounded-[10px] bg-muted py-1.5 pr-1.5 pl-3">
              <span className="min-w-0 flex-1 py-1 text-sm [overflow-wrap:anywhere]">{note.text}</span>
              <Button variant="ghost" size="icon" className={icon} aria-label={t("asst.memory.edit", { text: note.text })} onClick={() => setEditing({ id: note.id, text: note.text })}>
                <PencilIcon aria-hidden="true" className="size-4" />
              </Button>
              <Button variant="ghost" size="icon" className={icon} disabled={busy} aria-label={t("asst.memory.delete", { text: note.text })} onClick={() => void change({ type: "memory.delete", ids: [note.id] })}>
                <XIcon aria-hidden="true" className="size-4" />
              </Button>
            </li>
          )
        )}
      </ul>
    </>
  );
}
