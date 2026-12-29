"use client";

/** The rules in order of priority, with a switch on each; dragged or moved with the arrow keys. */
import { ArrowDownIcon, GripVerticalIcon, PlusIcon } from "lucide-react";
import { useRef, useState } from "react";
import { ruleTitle } from "@/components/personal/describe";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
import type { AutoRule, RuleStats } from "./contract";
import { move } from "./model";
import type { AutomationPage } from "./page-context";
import { addButton, panel, quiet, rows, rowSub, rowTitle } from "./ui";
import { useCount } from "./words";

export function RulesTab({ page }: { page: AutomationPage }) {
  const { t } = useI18n();
  const count = useCount();
  const { data } = page;
  const rules = data.rules;
  const list = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const number = (id: string) => rules.findIndex((rule) => rule.id === id) + 1;

  const reorder = (from: number, to: number) => {
    if (from === to || to < 0 || to >= rules.length) return;
    page.change({ type: "rules.reorder", ids: move(rules.map((rule) => rule.id), from, to) }, t("auto.rule.moved"));
  };
  /** How many of the other rows the pointer has passed. */
  const placeAt = (y: number, from: number) =>
    [...(list.current?.children ?? [])].filter((row, index) => {
      if (index === from) return false;
      const box = row.getBoundingClientRect();
      return y > box.top + box.height / 2;
    }).length;

  const line = (rule: AutoRule, stats: RuleStats | undefined) => {
    if (!rule.enabled) return t("auto.rule.off");
    if (!stats) return null;
    return stats.applied < stats.matched ? count("auto.rule.partial", stats.matched, { applied: stats.applied }) : count("auto.ops", stats.matched);
  };
  const chip = "cursor-pointer rounded-full border-0 bg-[#fef3c7] px-2 py-0.5 text-[11px] font-semibold text-[#92400e] relative after:absolute after:-inset-1.5";

  return (
    <>
      {rules.length > 1 && (
        <p className="flex items-start gap-2 px-1 text-ui text-muted-foreground">
          <ArrowDownIcon aria-hidden="true" className="mt-0.5 size-4 flex-none" />
          {t("auto.rules.order")}
        </p>
      )}
      {rules.length === 0 ? (
        <p className="px-1 text-ui text-muted-foreground">{t("auto.rules.empty")}</p>
      ) : (
        <Card className={cn(panel, "px-4.5 py-1 max-sm:px-3 max-sm:py-1")}>
          <ol ref={list} className={rows}>
            {rules.map((rule, index) => {
              const stats = data.ruleStats?.find((item) => item.ruleId === rule.id);
              const title = ruleTitle(rule, page.names);
              const sub = line(rule, stats);
              const target = drag && drag.from !== drag.to && drag.to === index;
              return (
                <li
                  key={rule.id}
                  className={cn(
                    "flex min-h-14 items-center gap-2.5 py-2",
                    drag?.from === index && "opacity-40",
                    target && (drag.to < drag.from ? "shadow-[inset_0_2px_0_var(--primary)]" : "shadow-[inset_0_-2px_0_var(--primary)]")
                  )}
                >
                  <button
                    type="button"
                    className="grid h-10 w-6 flex-none cursor-grab touch-none place-items-center border-0 bg-transparent p-0 text-[#c4c4cc] active:cursor-grabbing max-md:h-11 max-md:w-8"
                    aria-label={t("auto.rule.drag", { n: index + 1, name: title })}
                    disabled={page.busy}
                    onKeyDown={(event) => {
                      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                      event.preventDefault();
                      reorder(index, index + (event.key === "ArrowUp" ? -1 : 1));
                    }}
                    onPointerDown={(event) => {
                      event.currentTarget.setPointerCapture(event.pointerId);
                      setDrag({ from: index, to: index });
                    }}
                    onPointerMove={(event) => {
                      if (!drag) return;
                      // Near an edge the page goes on, so that a long list can be crossed.
                      if (event.clientY < 70) window.scrollBy(0, -12);
                      else if (event.clientY > window.innerHeight - 90) window.scrollBy(0, 12);
                      const to = placeAt(event.clientY, drag.from);
                      if (to !== drag.to) setDrag({ from: drag.from, to });
                    }}
                    onPointerUp={() => {
                      if (drag) reorder(drag.from, drag.to);
                      setDrag(null);
                    }}
                    onPointerCancel={() => setDrag(null)}
                  >
                    <GripVerticalIcon aria-hidden="true" className="size-4" />
                  </button>
                  <span aria-hidden="true" className={cn("num grid size-6 flex-none place-items-center rounded-lg text-xs font-bold", rule.enabled ? "bg-brand-soft text-primary" : "bg-muted text-muted-foreground")}>
                    {index + 1}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
                    <button type="button" className="flex w-full cursor-pointer flex-col gap-0.5 border-0 bg-transparent p-0 text-left" onClick={() => page.open(`rule:${rule.id}`)}>
                      <span className={cn(rowTitle, !rule.enabled && "text-muted-foreground")}>{title}</span>
                      {sub && <span className={rowSub}>{sub}</span>}
                    </button>
                    {rule.enabled && stats && (stats.beats.length > 0 || stats.beatenBy.length > 0) && (
                      <div className="flex flex-wrap gap-1">
                        {stats.beats.map((overlap) => (
                          <button key={overlap.ruleId} type="button" className={chip} onClick={() => page.open(`conflict:${rule.id}:${overlap.ruleId}`)}>
                            {t("auto.rule.beats", { n: number(overlap.ruleId), ops: count("auto.ops", overlap.count) })}
                          </button>
                        ))}
                        {stats.beatenBy.map((overlap) => (
                          <button key={overlap.ruleId} type="button" className={chip} onClick={() => page.open(`conflict:${overlap.ruleId}:${rule.id}`)}>
                            {count("auto.rule.beaten", overlap.count, { n: number(overlap.ruleId) })}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <Switch
                    checked={rule.enabled}
                    disabled={page.busy}
                    aria-label={t("rules.on", { rule: title })}
                    onCheckedChange={(enabled) => page.change({ type: "rules.update", items: [{ id: rule.id, enabled }] }, t("rules.saved"))}
                  />
                </li>
              );
            })}
          </ol>
        </Card>
      )}
      <div className="flex flex-col items-center">
        <button type="button" className={addButton} onClick={() => page.open("rule-new")}>
          <PlusIcon aria-hidden="true" className="size-4.5" />
          {t("auto.rules.addManual")}
        </button>
        {/* Where money sent to an account without statements is recognised. */}
        <button type="button" className={quiet} onClick={() => page.open("accounts")}>
          {t("rules.accounts.title")}
          {data.ownAccounts.length > 0 && ` · ${data.ownAccounts.length}`}
        </button>
      </div>
    </>
  );
}
