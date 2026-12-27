"use client";

/** Past imports, collapsed to one line, each of which can be undone. */
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Chips, dangerBox, editItem, editList, editName, FoldCard } from "@/components/bits";
import { showNotice } from "@/components/manual/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ImportRecord } from "@/lib/import/service";
import { LANG_LOCALE } from "@/lib/i18n";
import { formatNumber } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
import { call } from "./api";
import { isolate } from "./logic";

export function ImportHistory() {
  const { t, lang } = useI18n();
  const router = useRouter();
  const [imports, setImports] = useState<ImportRecord[]>([]);
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let stale = false;
    void call<{ imports: ImportRecord[] }>("GET", "/api/import/imports").then((reply) => {
      if (!stale && reply.data) setImports(reply.data.imports);
    });
    return () => {
      stale = true;
    };
  }, [version]);

  if (imports.length === 0) return null;
  const date = new Intl.DateTimeFormat(LANG_LOCALE[lang], { dateStyle: "medium", timeStyle: "short" });

  const undo = async (id: string) => {
    setBusy(true);
    const reply = await call("POST", `/api/import/imports/${encodeURIComponent(id)}/undo`);
    setBusy(false);
    setAsking(null);
    showNotice(reply.data ? { text: t("imp.history.done") } : { text: t("imp.history.failed"), bad: true });
    setVersion((current) => current + 1);
    router.refresh();
  };

  return (
    <FoldCard title={`${t("imp.history")} (${imports.length})`}>
      <ul className={editList}>
        {imports.map((item) => (
          <li key={item.id} className={editItem}>
            <span className={editName}>
              <strong>{item.files.map(isolate).join(", ")}</strong>
              <span className="text-ui text-muted-foreground">
                {date.format(item.confirmedAt)} · {t("imp.history.added", { count: formatNumber(item.added) })}
              </span>
            </span>
            {item.status === "undone" ? (
              <Badge>{t("imp.history.undone")}</Badge>
            ) : asking === item.id ? (
              <div className={cn(dangerBox, "basis-full")} role="alert">
                <p>
                  {item.added === 0
                    ? t("imp.history.askNothing")
                    : item.accountsCreated > 0
                      ? t("imp.history.ask", { count: formatNumber(item.added), accounts: item.accountsCreated })
                      : t("imp.history.askNoAccounts", { count: formatNumber(item.added) })}
                </p>
                <Chips>
                  <Button variant="destructive" className="min-h-9" disabled={busy} onClick={() => void undo(item.id)}>
                    {t("imp.history.yes")}
                  </Button>
                  <Button
                    className="min-h-9"
                    autoFocus
                    onClick={() => {
                      setAsking(null);
                      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-undo="${CSS.escape(item.id)}"]`)?.focus());
                    }}
                  >
                    {t("imp.history.no")}
                  </Button>
                </Chips>
              </div>
            ) : (
              <Button className="min-h-9" data-undo={item.id} aria-label={t("imp.history.undoLabel", { files: item.files.join(", ") })} onClick={() => setAsking(item.id)}>
                {t("imp.history.undo")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </FoldCard>
  );
}
