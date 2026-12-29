"use client";

/** One category: what lands in it by itself, and what can be done with it. */
import { XIcon } from "lucide-react";
import Link from "next/link";
import { ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { ruleTitle } from "@/components/personal/describe";
import { useI18n } from "@/lib/i18n-context";
import { PROTECTED_CATEGORIES } from "@/lib/personal/catalog";
import { cn } from "@/lib/utils";
import { AskButtons } from "./ask-buttons";
import { rulesOfCategory, subjectOf } from "./model";
import type { AutomationPage } from "./page-context";
import { dialog, facts, iconButton, quiet } from "./ui";
import { useCount } from "./words";

export function CategoryDetails({ page, id }: { page: AutomationPage; id: string }) {
  const { t, categoryName } = useI18n();
  const count = useCount();
  const info = page.catalog.get(id);
  if (!info || info.removed) return null;
  const rules = rulesOfCategory(page.data.rules, id);
  const uses = page.data.counts[id] ?? 0;
  const name = categoryName(id);
  return (
    <ResponsiveDialog open onOpenChange={(open) => !open && page.close()} title={name} className={dialog}>
      <p className="text-ui text-muted-foreground">{[info.group === id ? "" : categoryName(info.group), count("auto.ops", uses)].filter(Boolean).join(" · ")}</p>
      <div className="flex flex-col gap-1">
        <h3 className="text-ui font-semibold">{t("auto.category.auto")}</h3>
        <p className="text-xs leading-normal text-muted-foreground">{t(rules.length ? "auto.category.autoHint" : "auto.category.noRules")}</p>
        {rules.length > 0 && (
          <ul className={cn(facts, "mt-1 flex flex-col divide-y divide-[#e9e9ec] pr-1 pl-3")}>
            {rules.map((rule) => {
              const label = subjectOf(rule.conditions) ?? ruleTitle(rule, page.names);
              return (
                <li key={rule.id} className="flex min-h-10 items-center justify-between gap-2">
                  <button type="button" className="min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-sm font-medium" onClick={() => page.open(`rule:${rule.id}`)}>
                    {label}
                  </button>
                  <button
                    type="button"
                    className={iconButton}
                    disabled={page.busy}
                    aria-label={t("auto.category.dropRule", { name: label })}
                    onClick={() => page.change({ type: "rules.delete", ids: [rule.id] }, t("rules.deleted"))}
                  >
                    <XIcon aria-hidden="true" className="size-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <AskButtons verb="change" prompt={t("auto.ask.category", { name })} onNavigate={page.close} />
      <div className="flex flex-wrap justify-center gap-x-5">
        <Link href={`/transactions?only=${encodeURIComponent(id)}`} className={quiet}>
          {t("auto.showOps")}
        </Link>
        <button type="button" className={quiet} onClick={() => page.open(`category-edit:${id}`)}>
          {t("auto.editManual")}
        </button>
        {!PROTECTED_CATEGORIES.has(id) && (
          <button type="button" className={quiet} onClick={() => page.open(`delete:${id}`)}>
            {t("auto.delete")}
          </button>
        )}
      </div>
    </ResponsiveDialog>
  );
}
