"use client";

import { useState } from "react";
import { send, useAccountOnly, useChange } from "@/components/manual/client";
import { DemoNotice, useAddEntry } from "@/components/manual/fields";
import { TransactionForm } from "@/components/manual/transaction-form";
import { CategoryChip, editItem, editList, editName, FoldCard } from "@/components/bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useFinance } from "@/lib/finance-context";
import { formatDate, formatMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
import { CloseIcon, EditIcon } from "@/components/icons";

export function PlannedSection({ open = false }: { open?: boolean }) {
  const { t } = useI18n();
  const f = useFinance();
  const { change, busy } = useChange();
  const accountOnly = useAccountOnly();
  const [adding, setAdding] = useState(false);
  const add = useAddEntry(() => setAdding(true), "/recurring");
  const [editing, setEditing] = useState<string | null>(null);
  const rows = f.allTransactions.filter((row) => row.isPlanned);

  const icon = "hover:bg-segment hover:text-foreground";

  return (
    <FoldCard
      defaultOpen={open}
      title={
        <>
          {t("edit.planned.title")} <Badge>{rows.length}</Badge>
        </>
      }
    >
      <p className="text-ui text-muted-foreground">{t("edit.planned.hint")}</p>
      {rows.length === 0 && <p className="text-ui text-muted-foreground">{t("edit.planned.empty")}</p>}
      <ul className={editList}>
        {rows.map((row) => (
          <li key={row.id} className={editItem}>
            {editing === row.id ? (
              <TransactionForm row={row} planned onClose={() => setEditing(null)} />
            ) : (
              <>
                <span className="text-ui text-muted-foreground">{formatDate(row.bookingDateISO)}</span>
                <span className={editName}>
                  <strong>{row.merchant}</strong>
                  <span className="text-ui text-muted-foreground">{row.accountAlias}</span>
                </span>
                <CategoryChip category={row.category} />
                <span className={cn("num", row.amount >= 0 && "text-good")}>
                  {row.amount >= 0 ? "+" : "−"}
                  {formatMoney(Math.abs(row.amount), row.currency)}
                </span>
                <span className="inline-flex whitespace-nowrap">
                  <Button variant="ghost" size="icon" className={icon} aria-label={t("edit.editRow", { name: row.merchant })} title={t("edit.edit")} onClick={() => accountOnly(() => setEditing(row.id))}>
                    <EditIcon />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className={icon}
                    disabled={busy}
                    aria-label={t("edit.deleteRow", { name: row.merchant })}
                    title={t("edit.delete")}
                    onClick={() => accountOnly(() => void change(() => send("DELETE", `/api/planned/${row.id}`), () => t("edit.plannedDeleted")))}
                  >
                    <CloseIcon />
                  </Button>
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
      {!adding ? <Button onClick={add}>{t("edit.addPlanned")}</Button> : f.isDemo ? <DemoNotice onClose={() => setAdding(false)} /> : <TransactionForm planned onClose={() => setAdding(false)} />}
    </FoldCard>
  );
}
