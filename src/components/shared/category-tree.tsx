"use client";

/**
 * Groups and their categories, the person's own included, with a search box and three-way group ticks.
 * Everything is ticked until something is taken off. Controlled by a `Choice` (`useChoiceParam`).
 */
import { ChevronDownIcon, SearchIcon } from "@/components/icons";
import { useId, useMemo, useState } from "react";
import { Dot } from "@/components/bits";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useCatalog } from "@/lib/catalog-context";
import { allTicked, categoryTree, noneTicked, searchTree, setTicks, tickOf, type TreeGroup } from "@/lib/category-tree";
import { isChosen, type Choice } from "@/lib/filters";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";

export interface CategoryTreeProps {
  value: Choice;
  onChange: (value: Choice) => void;
  /** Adds the line "no category", whose id is `UNSORTED`. */
  unsorted?: boolean;
  /** For the list: give it a height to scroll in. */
  className?: string;
}

const row = "flex min-h-8 cursor-pointer items-center gap-2.5 max-md:min-h-11";

export function CategoryTree({ value, onChange, unsorted, className }: CategoryTreeProps) {
  const { t, categoryName } = useI18n();
  const catalog = useCatalog();
  const [query, setQuery] = useState("");
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const tree = useMemo(() => categoryTree(catalog, categoryName, unsorted ? t("tree.unsorted") : undefined), [catalog, categoryName, unsorted, t]);
  const shown = searchTree(tree, query);
  const all = tree.flatMap((group) => group.categories.map((category) => category.id));
  const ticked = all.filter((id) => isChosen(value, id)).length;

  const toggle = (id: string) =>
    setOpened((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <div data-slot="category-tree" className="flex min-h-0 flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-ui font-semibold">
          {ticked === all.length ? t("tree.title.all") : t("tree.title.some", { count: ticked, total: all.length })}
        </span>
        <Button variant="link" size="none" className="text-ui max-md:min-h-11" onClick={() => onChange(ticked === all.length ? noneTicked() : allTicked())}>
          {ticked === all.length ? t("tree.none") : t("tree.all")}
        </Button>
      </div>
      <label className="flex min-h-10 flex-none items-center gap-2 rounded-md border border-input px-3 text-muted-foreground focus-within:border-primary focus-within:ring-3 focus-within:ring-brand-soft max-md:min-h-11">
        <SearchIcon aria-hidden="true" className="size-4 flex-none" />
        <input type="search" className="min-w-0 flex-1 border-0 bg-transparent text-sm text-foreground outline-none" value={query} placeholder={t("tree.search")} aria-label={t("tree.search")} onChange={(event) => setQuery(event.target.value)} />
      </label>
      <ul className={cn("overflow-y-auto", className)}>
        {shown.map((group) => (
          // What a search found is shown open.
          <Group key={group.id} group={group} all={tree.find((item) => item.id === group.id) ?? group} open={Boolean(query.trim()) || opened.has(group.id)} onToggle={() => toggle(group.id)} value={value} onChange={onChange} />
        ))}
        {shown.length === 0 && <li className="py-2 text-ui text-muted-foreground">{t("tree.empty")}</li>}
      </ul>
    </div>
  );
}

function Group({
  group,
  all,
  open,
  onToggle,
  value,
  onChange,
}: {
  group: TreeGroup;
  /** The same group with every category, whatever the search shows. */
  all: TreeGroup;
  open: boolean;
  onToggle: () => void;
  value: Choice;
  onChange: (value: Choice) => void;
}) {
  const { t } = useI18n();
  const listId = useId();
  const ids = all.categories.map((category) => category.id);
  const tick = tickOf(value, ids);
  // A group that is one category of the same name is one line.
  const single = ids.length === 1 && all.categories[0].name === group.name;

  return (
    <li>
      <div className="flex items-center gap-1">
        <label className={cn(row, "min-w-0 flex-1")}>
          <Checkbox checked={tick === "some" ? "indeterminate" : tick === "all"} onCheckedChange={() => onChange(setTicks(value, ids, tick !== "all"))} />
          <Dot color={group.color} className="size-2" />
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{group.name}</span>
          {!single && <span className="text-xs text-muted-foreground">{ids.length}</span>}
        </label>
        {!single && (
          <button type="button" className="grid size-8 flex-none cursor-pointer place-items-center rounded-md border-0 bg-transparent text-muted-foreground hover:bg-muted max-md:size-11" aria-expanded={open} aria-controls={listId} aria-label={t("tree.expand", { name: group.name })} onClick={onToggle}>
            <ChevronDownIcon className={cn("size-3.5", open && "rotate-180")} />
          </button>
        )}
      </div>
      {!single && (
        <ul id={listId} hidden={!open} className="pl-6.5">
          {group.categories.map((category) => (
            <li key={category.id}>
              <label className={cn(row, "text-sm text-ink-2")}>
                <Checkbox checked={isChosen(value, category.id)} onCheckedChange={(state) => onChange(setTicks(value, [category.id], state === true))} />
                <span className="truncate">{category.name}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
