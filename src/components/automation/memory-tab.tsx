"use client";

/** Facts for the assistant. They change no figure. */
import { XIcon } from "lucide-react";
import { useState } from "react";
import { Card } from "@/components/ui/card";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
import type { AutomationPage } from "./page-context";
import { field, iconButton, panel, quiet, rowSub, rowTitle } from "./ui";

export function MemoryTab({ page }: { page: AutomationPage }) {
  const { t, lang } = useI18n();
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const day = new Intl.DateTimeFormat(lang, { day: "numeric", month: "short" });

  return (
    <>
      {page.data.memory.length > 0 && (
        <Card className={cn(panel, "px-4.5 py-1 max-sm:px-4 max-sm:py-1")}>
          <ul className="flex flex-col divide-y">
            {page.data.memory.map((note) => (
              <li key={note.id} className="flex min-h-14 items-center gap-3 py-2">
                {editing?.id === note.id ? (
                  <form
                    className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      page.change({ type: "memory.update", items: [editing] }, t("rules.saved"), () => setEditing(null));
                    }}
                  >
                    <input className={cn(field, "flex-1 basis-52")} autoFocus maxLength={500} aria-label={t("auto.memory.edit")} value={editing.text} onChange={(event) => setEditing({ id: note.id, text: event.target.value })} />
                    <button type="submit" className={cn(quiet, "font-semibold text-primary")} disabled={page.busy || !editing.text.trim()}>
                      {t("auto.save")}
                    </button>
                    <button type="button" className={quiet} onClick={() => setEditing(null)}>
                      {t("edit.cancel")}
                    </button>
                  </form>
                ) : (
                  <>
                    <button type="button" className="flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5 border-0 bg-transparent p-0 text-left" onClick={() => setEditing({ id: note.id, text: note.text })}>
                      <span className={rowTitle}>{note.text}</span>
                      <span className={rowSub}>
                        {t(note.createdBy === "user" ? "auto.memory.byHand" : "auto.memory.byChat")} · {day.format(note.createdAt)}
                      </span>
                    </button>
                    <button
                      type="button"
                      className={iconButton}
                      disabled={page.busy}
                      aria-label={t("edit.deleteRow", { name: note.text })}
                      onClick={() => page.change({ type: "memory.delete", ids: [note.id] }, t("rules.deleted"))}
                    >
                      <XIcon aria-hidden="true" className="size-4" />
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim()) page.change({ type: "memory.add", texts: [text] }, t("rules.saved"), () => setText(""));
        }}
      >
        <input className={cn(field, "flex-1 bg-card shadow-[0_4px_16px_rgba(16,24,40,0.06)]")} maxLength={500} aria-label={t("auto.memory.placeholder")} placeholder={t("auto.memory.placeholder")} value={text} onChange={(event) => setText(event.target.value)} />
        <button type="submit" className="min-h-11 flex-none cursor-pointer rounded-xl border-0 bg-card px-4 text-sm font-semibold shadow-[0_4px_16px_rgba(16,24,40,0.06)] disabled:opacity-60" disabled={page.busy}>
          {t("auto.memory.add")}
        </button>
      </form>
    </>
  );
}
