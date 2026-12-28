"use client";

/** A rule read in plain words, and which of two rules decides an operation. */
import { ArrowUpDownIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { send } from "@/components/manual/client";
import { describeActions, describeConditions, ruleTitle } from "@/components/personal/describe";
import { ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Switch } from "@/components/ui/switch";
import { formatMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import type { RulePreview } from "@/lib/personal/preview";
import { cn } from "@/lib/utils";
import { AskButtons } from "./ask-buttons";
import { subjectOf } from "./model";
import type { AutomationPage } from "./page-context";
import { dialog, facts as factBox, quiet, secondary } from "./ui";
import { useCount } from "./words";

export function RuleDetails({ page, id }: { page: AutomationPage; id: string }) {
  const { t } = useI18n();
  const count = useCount();
  const rule = page.data.rules.find((item) => item.id === id);
  const stats = page.data.ruleStats?.find((item) => item.ruleId === id);
  const [counted, setCounted] = useState<number | null>(null);
  const asked = rule && !stats ? JSON.stringify({ conditions: rule.conditions, actions: rule.actions }) : "";
  useEffect(() => {
    if (!asked) return;
    let stale = false;
    void send("POST", "/api/personal/preview", { rule: JSON.parse(asked), ruleId: id }).then((response) => {
      const preview = (response as unknown as { preview?: RulePreview }).preview;
      if (!stale && preview) setCounted(preview.matched);
    });
    return () => {
      stale = true;
    };
  }, [asked, id]);

  if (!rule) return null;
  const title = ruleTitle(rule, page.names);
  const matched = stats?.matched ?? counted;
  const text = subjectOf(rule.conditions);
  const operations = text ? `/transactions?q=${encodeURIComponent(text)}` : rule.actions.category ? `/transactions?only=${encodeURIComponent(rule.actions.category)}` : null;
  const facts: [string, string][] = [
    [t("auto.rule.when"), describeConditions(rule.conditions, page.names)],
    [t("auto.rule.then"), describeActions(rule.actions, page.names)],
    ...(matched === null ? [] : ([[t("auto.rule.affects"), count("auto.rule.andNew", matched)]] as [string, string][])),
  ];

  return (
    <ResponsiveDialog open onOpenChange={(open) => !open && page.close()} title={title} className={dialog}>
      <dl className={cn(factBox, "m-0 flex flex-col gap-2.5 p-3.5")}>
        {facts.map(([name, value]) => (
          <div key={name} className="flex justify-between gap-4 text-sm">
            <dt className="flex-none text-muted-foreground">{name}</dt>
            <dd className="m-0 min-w-0 text-right font-medium [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
      <label className="flex min-h-9 items-center justify-between gap-3 text-sm font-semibold">
        {t("auto.rule.enabled")}
        <Switch checked={rule.enabled} disabled={page.busy} onCheckedChange={(enabled) => page.change({ type: "rules.update", items: [{ id, enabled }] }, t("rules.saved"))} />
      </label>
      <AskButtons verb="change" prompt={t("auto.ask.rule", { name: title })} onNavigate={page.close} />
      <div className="flex flex-wrap justify-center gap-x-5">
        {operations && (
          <Link href={operations} className={quiet}>
            {t("auto.showOps")}
          </Link>
        )}
        <button type="button" className={quiet} onClick={() => page.open(`rule-edit:${id}`)}>
          {t("auto.editManual")}
        </button>
        <button type="button" className={quiet} disabled={page.busy} onClick={() => page.change({ type: "rules.delete", ids: [id] }, t("rules.deleted"), page.dismiss)}>
          {t("auto.delete")}
        </button>
      </div>
    </ResponsiveDialog>
  );
}

export function RuleConflict({ page, winner, loser }: { page: AutomationPage; winner: string; loser: string }) {
  const { t, lang } = useI18n();
  const { rules, ruleStats } = page.data;
  const first = rules.findIndex((rule) => rule.id === winner);
  const second = rules.findIndex((rule) => rule.id === loser);
  const overlap = ruleStats?.find((item) => item.ruleId === winner)?.beats.find((item) => item.ruleId === loser);
  if (first < 0 || second < 0 || !overlap) return null;
  const { example } = overlap;
  const day = new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${example.date}T00:00:00Z`));

  const swap = () => {
    const ids = rules.map((rule) => rule.id);
    [ids[first], ids[second]] = [ids[second], ids[first]];
    page.change({ type: "rules.reorder", ids }, t("auto.rule.moved"), page.close);
  };
  const row = (index: number, wins: boolean) => (
    <div className={cn("flex items-center gap-3 rounded-xl border-2 px-3.5 py-3", wins ? "border-primary" : "border-border opacity-60")}>
      <span aria-hidden="true" className={cn("num grid size-6 flex-none place-items-center rounded-lg text-xs font-bold", wins ? "bg-primary text-primary-foreground" : "bg-muted")}>
        {index + 1}
      </span>
      <span className={cn("min-w-0 flex-1 text-sm font-semibold [overflow-wrap:anywhere]", !wins && "line-through")}>{ruleTitle(rules[index], page.names)}</span>
      <span className={cn("flex-none text-xs font-semibold", wins && "text-primary")}>{t(wins ? "auto.conflict.wins" : "auto.conflict.no")}</span>
    </div>
  );

  return (
    <ResponsiveDialog open onOpenChange={(open) => !open && page.close()} title={t("auto.conflict.title")} className={dialog}>
      <div className="flex items-start justify-between gap-3 rounded-xl bg-muted px-3.5 py-3">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-sm font-semibold">{example.merchant}</span>
          <span className="text-xs text-muted-foreground">{t("auto.conflict.both", { date: day })}</span>
        </span>
        <span className="num flex-none text-sm font-semibold">{formatMoney(example.amount, example.currency)}</span>
      </div>
      {row(first, true)}
      {row(second, false)}
      <button type="button" className={secondary} disabled={page.busy} onClick={swap}>
        <ArrowUpDownIcon aria-hidden="true" className="size-4.5" />
        {t("auto.conflict.swap")}
      </button>
    </ResponsiveDialog>
  );
}
