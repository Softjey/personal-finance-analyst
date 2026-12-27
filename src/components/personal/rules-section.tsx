"use client";

/** The rules in plain sentences: on or off, order, edit with a preview. */
import { useState } from "react";
import { useAccountOnly } from "@/components/manual/client";
import { describeActions, describeConditions, type Names } from "@/components/personal/describe";
import { RuleEditor } from "@/components/personal/rule-editor";
import { item, itemName, note, section, sectionTitle } from "@/components/personal/styles";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import type { PersonalData, usePersonal } from "@/components/personal/use-personal";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";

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
    <Card className={section}>
      <h2 className={sectionTitle}>{t("rules.title")}</h2>
      <p className={note}>{t(data.rules.length === 0 ? "rules.empty" : "rules.hint")}</p>
      <Button variant="default" className="self-start" onClick={() => accountOnly(() => setEditing("new"))}>
        + {t("rules.new")}
      </Button>
      {editing === "new" && (
        <RuleEditor
          data={data}
          busy={busy}
          onCancel={() => setEditing(null)}
          onSave={(rule) => void apply({ type: "rules.create", items: [rule] }, t("rules.saved")).then((ok) => ok && setEditing(null))}
        />
      )}
      <ol>
        {data.rules.map((rule, index) => {
          const sentence = `${describeConditions(rule.conditions, names)} → ${describeActions(rule.actions, names)}`;
          return (
            <li key={rule.id} className={item}>
              <Checkbox
                checked={rule.enabled}
                disabled={busy}
                aria-label={t("rules.on", { rule: sentence })}
                onCheckedChange={(state) => {
                  const enabled = state === true;
                  accountOnly(() => void apply({ type: "rules.update", items: [{ id: rule.id, enabled }] }));
                }}
              />
              <span className={cn(itemName, !rule.enabled && "text-muted-foreground line-through")}>{sentence}</span>
              <span className="flex flex-wrap gap-2">
                <Button disabled={busy || index === 0} aria-label={t("rules.up", { rule: sentence })} onClick={() => move(index, -1)}>
                  ↑
                </Button>
                <Button disabled={busy || index === data.rules.length - 1} aria-label={t("rules.down", { rule: sentence })} onClick={() => move(index, 1)}>
                  ↓
                </Button>
                <Button aria-label={t("edit.editRow", { name: sentence })} onClick={() => accountOnly(() => setEditing(rule.id))}>
                  {t("edit.edit")}
                </Button>
                <Button
                  disabled={busy}
                  aria-label={t("edit.deleteRow", { name: sentence })}
                  onClick={() => accountOnly(() => void apply({ type: "rules.delete", ids: [rule.id] }, t("rules.deleted")))}
                >
                  {t("edit.delete")}
                </Button>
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
    </Card>
  );
}
