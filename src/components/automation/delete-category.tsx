"use client";

/** Deleting a category asks where its operations and rules go. */
import { useState } from "react";
import { ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { useI18n } from "@/lib/i18n-context";
import type { Change } from "@/lib/personal/changes";
import { cn } from "@/lib/utils";
import { rulesOfCategory } from "./model";
import type { AutomationPage } from "./page-context";
import { field } from "./ui";
import { useCount } from "./words";

const NONE = "none";

export function DeleteCategory({ page, id }: { page: AutomationPage; id: string }) {
  const { t, categoryName } = useI18n();
  const count = useCount();
  const { catalog, data, busy, engine } = page;
  const info = catalog.get(id);
  const uses = data.counts[id] ?? 0;
  const rules = rulesOfCategory(data.rules, id).length;

  // "Без категорії" is its own choice, and the two "Other" ones are what it becomes today.
  const choices = catalog.categories.filter(
    (item) => item.id !== id && !item.removed && !item.hidden && !["Internal Transfer", "Other Expense", "Other Income"].includes(item.id)
  );
  const siblings = choices.filter((item) => item.group === info?.group).sort((a, b) => (data.counts[b.id] ?? 0) - (data.counts[a.id] ?? 0));
  const suggested = siblings[0]?.id ?? NONE;
  const ordered = [...siblings, ...choices.filter((item) => item.group !== info?.group)].map((item) => item.id);
  const [target, setTarget] = useState(suggested);
  const [query, setQuery] = useState("");
  const nameOf = (item: string) => (item === NONE ? t("auto.delete.none") : categoryName(item));
  const listed = [...ordered, NONE].filter((item) => nameOf(item).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));

  const remove = () => {
    if (!info) return;
    const other = info.group === "Income" || id === "Income" ? "Other Income" : "Other Expense";
    const moveTo = target === NONE ? other : target;
    const change = engine
      ? ({ type: "categories.delete", items: [{ id, moveTo: target === NONE ? null : target }] } as unknown as Change)
      : info.builtIn
        ? // Today a built-in category is hidden, with everything shown under the other one.
          ({ type: "categories.update", items: [{ id, hidden: true, replacedBy: moveTo }] } satisfies Change)
        : ({ type: "categories.delete", items: [{ id, moveTo }] } satisfies Change);
    page.change(change, t("rules.deleted"), page.dismiss);
  };

  if (!info || info.removed) return null;
  return (
    <ResponsiveDialog open onOpenChange={(open) => !open && page.close()} title={t("auto.delete.title", { name: categoryName(id) })}>
      <p className="text-ui text-muted-foreground">
        {uses || rules
          ? t("auto.delete.text", { what: [uses ? count("auto.ops", uses) : "", rules ? count("auto.rulesN", rules) : ""].filter(Boolean).join(` ${t("rules.and")} `) })
          : t("auto.delete.empty")}
      </p>
      <input className={field} type="search" aria-label={t("auto.search")} placeholder={t("auto.search")} value={query} onChange={(event) => setQuery(event.target.value)} />
      <div role="radiogroup" aria-label={t("auto.delete.target")} className="flex max-h-64 flex-none flex-col overflow-y-auto">
        {listed.map((item) => (
          <label key={item} className={cn("flex min-h-11 flex-none cursor-pointer items-center gap-2.5 rounded-xl px-3 text-sm", item === target && "bg-brand-soft font-semibold")}>
            <input type="radio" name="move-to" className="accent-primary" checked={item === target} onChange={() => setTarget(item)} />
            <span aria-hidden="true" className="size-2 flex-none rounded-full" style={{ background: item === NONE ? "#a1a1aa" : catalog.color(item) }} />
            <span className="min-w-0 flex-1 truncate">{nameOf(item)}</span>
            {item === suggested && <span className="text-xs font-normal text-muted-foreground">{t("auto.delete.suggested")}</span>}
          </label>
        ))}
      </div>
      <button type="button" className="min-h-11 flex-none cursor-pointer rounded-[10px] border-0 bg-bad px-4 text-sm font-semibold text-white disabled:opacity-50" disabled={busy} onClick={remove}>
        {uses || rules ? t("auto.delete.confirm", { name: nameOf(target) }) : t("auto.delete.plain")}
      </button>
    </ResponsiveDialog>
  );
}
