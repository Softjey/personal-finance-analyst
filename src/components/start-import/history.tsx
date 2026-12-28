"use client";

/** Past imports, one row each, whoever made them. Cancelling one takes its operations out again. */
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { call } from "@/components/import/api";
import { showNotice } from "@/components/manual/client";
import { dialogButton, ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";
import { LANG_LOCALE } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import type { ImportRecord } from "@/lib/import/service";
import { historyDate, historyRows, pluralKey, type HistoryRow } from "./logic";

const never = () => () => {};

export function History({ imports, onChanged }: { imports: ImportRecord[]; onChanged: () => Promise<void> }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const [asking, setAsking] = useState<HistoryRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => Date.now());
  // The server's clock and time zone are not the reader's, so dates are written in the browser.
  const inBrowser = useSyncExternalStore(never, () => true, () => false);

  if (!imports.length) return null;
  const locale = LANG_LOCALE[lang];
  const count = (base: string, value: number) => t(pluralKey(base, value, locale), { count: formatNumber(value) });
  const summary = (row: HistoryRow) => `${count("impage.files", row.files)}, ${count("impage.operations", row.added)}`;

  const undo = async (id: string) => {
    setBusy(true);
    const reply = await call("POST", `/api/import/imports/${encodeURIComponent(id)}/undo`);
    setBusy(false);
    setAsking(null);
    showNotice(reply.data ? { text: t("imp.history.done") } : { text: t("imp.history.failed"), bad: true });
    await onChanged();
    router.refresh();
  };

  return (
    <section className="flex flex-col gap-1 px-1 pt-2" aria-labelledby="history-title">
      <h2 id="history-title" className="mb-1 text-sm font-semibold text-muted-foreground">
        {t("imp.history")}
      </h2>
      <ul>
        {historyRows(imports).map((row) => (
          <li key={row.id} className="flex min-h-13 items-center gap-3 border-t py-1.5">
            <span className="flex min-w-0 flex-1 flex-col gap-0.5" title={row.names.join(", ")}>
              <span className="text-ui font-medium">{summary(row)}</span>
              <span className="text-xs text-muted-foreground">
                {[inBrowser && historyDate(row.at, locale, now), row.via && t("impage.via", { name: row.via }), row.undone && t("imp.history.undone")]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
            {!row.undone && (
              <Button variant="link" size="none" className="min-h-9 text-ui max-md:min-h-11" aria-label={t("imp.history.undoLabel", { files: row.names.join(", ") })} onClick={() => setAsking(row)}>
                {t("imp.history.undo")}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <ResponsiveDialog
        title={asking ? summary(asking) : t("imp.history")}
        open={asking !== null}
        onOpenChange={(open) => !open && setAsking(null)}
        footer={
          asking && (
            <>
              <Button className={dialogButton} onClick={() => setAsking(null)}>
                {t("imp.history.no")}
              </Button>
              <Button variant="destructive" className={dialogButton} disabled={busy} onClick={() => void undo(asking.id)}>
                {t("imp.history.yes")}
              </Button>
            </>
          )
        }
      >
        {asking && (
          <p className="text-sm leading-relaxed">
            {asking.added === 0
              ? t("imp.history.askNothing")
              : asking.accountsCreated > 0
                ? t("imp.history.ask", { count: formatNumber(asking.added), accounts: asking.accountsCreated })
                : t("imp.history.askNoAccounts", { count: formatNumber(asking.added) })}
          </p>
        )}
      </ResponsiveDialog>
    </section>
  );
}
