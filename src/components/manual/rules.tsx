"use client";

import { useEffect, useState } from "react";
import { send, useAccountOnly, useChange } from "@/components/manual/client";
import { CategoryChip } from "@/components/ui";
import type { CategoryRule } from "@/lib/dataset/store";
import { useFinance } from "@/lib/finance-context";
import { useI18n } from "@/lib/i18n-context";
import { CloseIcon } from "@/components/icons";

export function RulesSection() {
  const { t } = useI18n();
  const f = useFinance();
  const { change, busy } = useChange();
  const accountOnly = useAccountOnly();
  const [open, setOpen] = useState(false);
  const [rules, setRules] = useState<CategoryRule[]>([]);
  // Every change re-reads the dataset, so this also reloads the list after one.
  const version = f.allTransactions;

  useEffect(() => {
    if (!open) return;
    let stale = false;
    void fetch("/api/rules")
      .then((response) => response.json() as Promise<{ rules: CategoryRule[] }>)
      .then((data) => !stale && setRules(data.rules))
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [open, version]);

  return (
    <details className="card edit-section" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t("edit.rules.title")}</summary>
      <p className="sub">{t(rules.length === 0 ? "edit.rules.empty" : "edit.rules.hint")}</p>
      <ul className="edit-list">
        {rules.map((rule) => (
          <li key={rule.id}>
            <span className="edit-name">
              <strong>{rule.pattern}</strong>
            </span>
            <CategoryChip category={rule.category} />
            <button
              type="button"
              className="icon-btn"
              disabled={busy}
              aria-label={t("edit.rules.delete", { pattern: rule.pattern })}
              title={t("edit.delete")}
              onClick={() => accountOnly(() => void change(() => send("DELETE", `/api/rules/${rule.id}`), () => t("edit.ruleDeleted")))}
            >
              <CloseIcon />
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
