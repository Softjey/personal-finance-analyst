"use client";

/** The shelves: groups and their categories, with how many operations each holds. */
import { ChevronDownIcon, ChevronRightIcon, PencilIcon, PlusIcon, SearchIcon } from "lucide-react";
import { useState } from "react";
import { categoryTree, searchTree, type TreeGroup } from "@/lib/category-tree";
import { useI18n } from "@/lib/i18n-context";
import { useQueryText } from "@/lib/use-query-state";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { categoriesOf, rulesOfCategory, subjectOf } from "./model";
import type { AutomationPage } from "./page-context";
import { addButton, iconButton, listRow, panel, quiet, rowSub, rowTitle } from "./ui";
import { useCount } from "./words";

export function CategoriesTab({ page }: { page: AutomationPage }) {
  const { t, categoryName } = useI18n();
  const count = useCount();
  const { catalog, data } = page;
  const [query, setQuery] = useQueryText("q");
  const [open, setOpen] = useState<readonly string[]>([]);

  const tree = categoryTree(catalog, categoryName);
  // Own groups that have no category yet.
  for (const group of catalog.groups) {
    if (!group.builtIn && !tree.some((item) => item.id === group.id)) tree.push({ id: group.id, name: categoryName(group.id), color: group.color, categories: [] });
  }
  const groups = searchTree(tree, query);
  const hidden = catalog.categories.filter((item) => item.hidden && !item.removed);

  const groupLine = (group: TreeGroup) => {
    const ids = new Set(group.categories.map((item) => item.id));
    const uses = group.categories.reduce((sum, item) => sum + (data.counts[item.id] ?? 0), 0);
    const rules = data.rules.filter((rule) => categoriesOf(rule.actions).some((id) => ids.has(id))).length;
    return [count("auto.ops", uses), rules ? t("auto.automatically", { count: rules }) : ""].filter(Boolean).join(" · ");
  };
  const categoryLine = (id: string) => {
    const examples = data.examples?.[id] ?? [...new Set(rulesOfCategory(data.rules, id).map((rule) => subjectOf(rule.conditions)))].filter(Boolean).slice(0, 3);
    return [count("auto.ops", data.counts[id] ?? 0), examples.join(", ")].filter(Boolean).join(" · ");
  };
  const dot = (color: string) => <span aria-hidden="true" className="size-3 flex-none rounded-full" style={{ background: color }} />;
  const main = "flex min-w-0 flex-1 cursor-pointer items-center gap-3 border-0 bg-transparent p-0 text-left";

  return (
    <>
      <label className="flex h-11 flex-none items-center gap-2 rounded-xl bg-card px-3.5 text-muted-foreground shadow-[0_4px_16px_rgba(16,24,40,0.06)] focus-within:ring-3 focus-within:ring-primary/30">
        <SearchIcon aria-hidden="true" className="size-4.5 flex-none" />
        <input className="min-w-0 flex-1 border-0 bg-transparent text-sm text-foreground outline-none" type="search" aria-label={t("auto.search")} placeholder={t("auto.search")} value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      {groups.length === 0 ? (
        <p className="px-1 text-ui text-muted-foreground">{t("auto.search.nothing")}</p>
      ) : (
        <Card className={cn(panel, "px-4.5 py-1 max-sm:px-4 max-sm:py-1")}>
          <ul className="flex flex-col divide-y">
            {groups.map((group) => {
              // A category that stands alone is shown as its own row.
              const alone = group.categories.length === 1 && group.categories[0].id === group.id;
              const expanded = Boolean(query.trim()) || open.includes(group.id);
              const toggle = () => (alone ? page.open(`category:${group.id}`) : setOpen((old) => (old.includes(group.id) ? old.filter((id) => id !== group.id) : [...old, group.id])));
              return (
                <li key={group.id}>
                  <div className={listRow}>
                    <button type="button" className={cn(main, "min-h-11")} aria-expanded={alone ? undefined : expanded} onClick={toggle}>
                      {dot(group.color)}
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className={rowTitle}>{group.name}</span>
                        <span className={rowSub}>{groupLine(group)}</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className={iconButton}
                      aria-label={t(alone ? "auto.category.editName" : "auto.group.editName", { name: group.name })}
                      onClick={() => page.open(alone ? `category-edit:${group.id}` : `group-edit:${group.id}`)}
                    >
                      <PencilIcon aria-hidden="true" className="size-4" />
                    </button>
                    <span aria-hidden="true" className="grid w-4 flex-none cursor-pointer place-items-center text-muted-foreground" onClick={toggle}>
                      {!alone && expanded ? <ChevronDownIcon className="size-4" /> : <ChevronRightIcon className="size-4" />}
                    </span>
                  </div>
                  {!alone && expanded && group.categories.length > 0 && (
                    <ul className="pb-1">
                      {group.categories.map((category) => (
                        <li key={category.id}>
                          <button type="button" className={cn(main, listRow, "pl-6")} onClick={() => page.open(`category:${category.id}`)}>
                            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <span className={rowTitle}>{category.name}</span>
                              <span className={rowSub}>{categoryLine(category.id)}</span>
                            </span>
                            <ChevronRightIcon aria-hidden="true" className="size-4 flex-none text-muted-foreground" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {hidden.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-3 px-1 text-ui text-muted-foreground">
          {t("auto.hidden")}
          {hidden.map((item) => (
            <button
              key={item.id}
              type="button"
              className={cn(quiet, "font-semibold")}
              disabled={page.busy}
              aria-label={t("auto.hidden.show", { name: categoryName(item.id) })}
              onClick={() => page.change({ type: "categories.update", items: [{ id: item.id, hidden: false }] }, t("rules.saved"))}
            >
              {categoryName(item.id)} ↺
            </button>
          ))}
        </p>
      )}
      <div className="flex flex-col">
        <button type="button" className={addButton} onClick={() => page.open("category-new")}>
          <PlusIcon aria-hidden="true" className="size-4.5" />
          {t("auto.category.addManual")}
        </button>
        <button type="button" className={addButton} onClick={() => page.open("group-new")}>
          <PlusIcon aria-hidden="true" className="size-4.5" />
          {t("auto.group.addManual")}
        </button>
      </div>
    </>
  );
}
