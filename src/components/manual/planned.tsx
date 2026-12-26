"use client";

import { useState } from "react";
import { send, useAccountOnly, useChange } from "@/components/manual/client";
import { DemoNotice, useAddEntry } from "@/components/manual/fields";
import { TransactionForm } from "@/components/manual/transaction-form";
import { CategoryChip } from "@/components/ui";
import { useFinance } from "@/lib/finance-context";
import { formatDate, formatMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { CloseIcon, EditIcon } from "@/components/icons";

export function PlannedSection({ open = false }: { open?: boolean }) {
  const { t } = useI18n();
  const f = useFinance();
  const { change, busy } = useChange();
  const accountOnly = useAccountOnly();
  const [adding, setAdding] = useState(false);
  const add = useAddEntry(() => setAdding(true), "/transactions");
  const [editing, setEditing] = useState<string | null>(null);
  const rows = f.allTransactions.filter((row) => row.isPlanned);

  return (
    <details className="card edit-section" open={open || undefined}>
      <summary>
        {t("edit.planned.title")} <span className="chip">{rows.length}</span>
      </summary>
      <p className="sub">{t("edit.planned.hint")}</p>
      {rows.length === 0 && <p className="sub">{t("edit.planned.empty")}</p>}
      <ul className="edit-list">
        {rows.map((row) => (
          <li key={row.id}>
            {editing === row.id ? (
              <TransactionForm row={row} planned onClose={() => setEditing(null)} />
            ) : (
              <>
                <span className="sub">{formatDate(row.bookingDateISO)}</span>
                <span className="edit-name">
                  <strong>{row.merchant}</strong>
                  <span className="sub">{row.accountAlias}</span>
                </span>
                <CategoryChip category={row.category} />
                <span className={`num ${row.amount >= 0 ? "positive" : ""}`}>
                  {row.amount >= 0 ? "+" : "−"}
                  {formatMoney(Math.abs(row.amount), row.currency)}
                </span>
                <span className="row-actions">
                  <button type="button" className="icon-btn" aria-label={t("edit.editRow", { name: row.merchant })} title={t("edit.edit")} onClick={() => accountOnly(() => setEditing(row.id))}>
                    <EditIcon />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={busy}
                    aria-label={t("edit.deleteRow", { name: row.merchant })}
                    title={t("edit.delete")}
                    onClick={() => accountOnly(() => void change(() => send("DELETE", `/api/planned/${row.id}`), () => t("edit.plannedDeleted")))}
                  >
                    <CloseIcon />
                  </button>
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
      {!adding ? (
        <button type="button" className="btn" onClick={add}>
          {t("edit.addPlanned")}
        </button>
      ) : f.isDemo ? (
        <DemoNotice onClose={() => setAdding(false)} />
      ) : (
        <TransactionForm planned onClose={() => setAdding(false)} />
      )}
    </details>
  );
}
