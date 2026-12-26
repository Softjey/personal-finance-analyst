"use client";

/** The rules in plain sentences: on or off, order, edit with a preview. */
import { useState } from "react";
import { useAccountOnly } from "@/components/manual/client";
import { describeActions, describeConditions, type Names } from "@/components/personal/describe";
import { RuleEditor } from "@/components/personal/rule-editor";
import type { PersonalData, usePersonal } from "@/components/personal/use-personal";
import { useI18n } from "@/lib/i18n-context";

export function RulesSection({ data, apply, busy }: { data: PersonalData; apply: ReturnType<typeof usePersonal>["apply"]; busy: boolean }) {
  const { t, categoryName } = useI18n();
  const accountOnly = useAccountOnly();
  // A rule id, or "new".
  const [editing, setEditing] = useState<string | null>(null);
  const names: Names = {
    t,
    category: categoryName,
    account: (id) =>
      data.accounts.find((item) => item.id === id)?.name ??
      data.ownAccounts.find((item) => item.id === id)?.name ??
      t("rules.accounts.unknown"),
  };
  const move = (index: number, step: -1 | 1) => {
    const ids = data.rules.map((rule) => rule.id);
    [ids[index], ids[index + step]] = [ids[index + step], ids[index]];
    accountOnly(() => void apply({ type: "rules.reorder", ids }));
  };

  return (
    <section className="card personal-section">
      <h2>{t("rules.title")}</h2>
      <p className="sub">{t(data.rules.length === 0 ? "rules.empty" : "rules.hint")}</p>
      <div className="chips">
        <button type="button" className="btn primary" onClick={() => accountOnly(() => setEditing("new"))}>
          + {t("rules.new")}
        </button>
      </div>
      {editing === "new" && (
        <RuleEditor
          data={data}
          busy={busy}
          onCancel={() => setEditing(null)}
          onSave={(rule) => void apply({ type: "rules.create", items: [rule] }, t("rules.saved")).then((ok) => ok && setEditing(null))}
        />
      )}
      <ol className="edit-list rule-list">
        {data.rules.map((rule, index) => {
          const sentence = `${describeConditions(rule.conditions, names)} → ${describeActions(rule.actions, names)}`;
          return (
            <li key={rule.id} className={`personal-item ${rule.enabled ? "" : "off"}`}>
              <label className="rule-toggle">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  disabled={busy}
                  aria-label={t("rules.on", { rule: sentence })}
                  onChange={(event) => {
                    const enabled = event.target.checked;
                    accountOnly(() => void apply({ type: "rules.update", items: [{ id: rule.id, enabled }] }));
                  }}
                />
              </label>
              <span className="edit-name">{sentence}</span>
              <span className="chips">
                <button type="button" className="btn small" disabled={busy || index === 0} aria-label={t("rules.up", { rule: sentence })} onClick={() => move(index, -1)}>
                  ↑
                </button>
                <button type="button" className="btn small" disabled={busy || index === data.rules.length - 1} aria-label={t("rules.down", { rule: sentence })} onClick={() => move(index, 1)}>
                  ↓
                </button>
                <button type="button" className="btn small" aria-label={t("edit.editRow", { name: sentence })} onClick={() => accountOnly(() => setEditing(rule.id))}>
                  {t("edit.edit")}
                </button>
                <button
                  type="button"
                  className="btn small"
                  disabled={busy}
                  aria-label={t("edit.deleteRow", { name: sentence })}
                  onClick={() => accountOnly(() => void apply({ type: "rules.delete", ids: [rule.id] }, t("rules.deleted")))}
                >
                  {t("edit.delete")}
                </button>
              </span>
              {editing === rule.id && (
                <RuleEditor
                  initial={rule}
                  ruleId={rule.id}
                  data={data}
                  busy={busy}
                  onCancel={() => setEditing(null)}
                  onSave={(next) =>
                    void apply({ type: "rules.update", items: [{ id: rule.id, ...next }] }, t("rules.saved")).then((ok) => ok && setEditing(null))
                  }
                />
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
