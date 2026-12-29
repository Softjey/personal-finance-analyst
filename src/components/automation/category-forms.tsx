"use client";

/** A category or a group by hand. */
import { XIcon } from "lucide-react";
import { useState } from "react";
import { ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { categoryTree } from "@/lib/category-tree";
import { useI18n } from "@/lib/i18n-context";
import { PROTECTED_CATEGORIES } from "@/lib/personal/catalog";
import type { Change } from "@/lib/personal/changes";
import { cn } from "@/lib/utils";
import { ColorPicker } from "./color-picker";
import type { AutomationPage } from "./page-context";
import { leastSimilarColor as suggestColor } from "@/lib/personal/palette";
import { dialog, field, label, primary, quiet } from "./ui";

const NONE = "none";

export function CategoryForm({ page, id }: { page: AutomationPage; id: string | null }) {
  const { t, categoryName } = useI18n();
  const { catalog, busy } = page;
  const info = id ? catalog.get(id) : undefined;
  const startName = id ? categoryName(id) : "";
  const startGroup = info && info.group !== info.id ? info.group : NONE;
  const [name, setName] = useState(startName);
  const [group, setGroup] = useState(startGroup);
  /** Null follows the suggestion, which changes with the group. */
  const [picked, setPicked] = useState<string | null>(info?.color ?? null);

  const tree = categoryTree(catalog, categoryName);
  const siblings = catalog.categories.filter((item) => item.id !== id && !item.removed && !item.hidden && item.group === group);
  const suggested = suggestColor((group === NONE ? catalog.groups : siblings).map((item) => item.color));
  const color = picked ?? suggested;
  // Groups with categories, and the person's own empty ones.
  const groups = [...tree.map((item) => item.id), ...catalog.groups.filter((item) => !item.builtIn && !tree.some((other) => other.id === item.id)).map((item) => item.id)];

  const save = () => {
    const trimmed = name.trim();
    const change: Change = info
      ? {
          type: "categories.update",
          items: [
            {
              id: info.id,
              ...(trimmed !== startName ? { name: trimmed } : {}),
              ...(group !== startGroup ? { group: group === NONE ? (info.builtIn ? info.id : null) : group } : {}),
              ...(color !== info.color ? { color } : {}),
            },
          ],
        }
      : { type: "categories.create", items: [{ name: trimmed, color, ...(group === NONE ? {} : { group }) }] };
    page.change(change, t("rules.saved"), page.close);
  };

  return (
    <ResponsiveDialog open onOpenChange={(open) => !open && page.close()} title={t(info ? "auto.category.edit" : "auto.category.new")} className={dialog}>
      <form
        className="flex flex-col gap-3.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) save();
        }}
      >
        <label className="flex flex-col gap-1.5">
          <span className={label}>{t("auto.name")}</span>
          <input className={field} required maxLength={40} autoFocus={!id} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <div className="flex flex-col gap-1.5">
          <span className={label} aria-hidden="true">
            {t("auto.group")}
          </span>
          <Select value={group} onValueChange={setGroup}>
            <SelectTrigger aria-label={t("auto.group")} className={cn(field, "border-0")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              <SelectItem value={NONE}>{t("auto.group.none")}</SelectItem>
              {groups
                .filter((item) => item !== id)
                .map((item) => (
                  <SelectItem key={item} value={item}>
                    {categoryName(item)}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
        <ColorPicker value={color} suggested={suggested} onChange={setPicked} />
        <button type="submit" className={primary} disabled={busy || !name.trim()}>
          {t("auto.save")}
        </button>
      </form>
      {info && !PROTECTED_CATEGORIES.has(info.id) && (
        <button type="button" className={cn(quiet, "self-center")} onClick={() => page.open(`delete:${info.id}`)}>
          {t("auto.category.delete")}
        </button>
      )}
    </ResponsiveDialog>
  );
}

export function GroupForm({ page, id }: { page: AutomationPage; id: string | null }) {
  const { t, categoryName } = useI18n();
  const { catalog, busy, engine } = page;
  const info = id ? catalog.group(id) : undefined;
  const tree = categoryTree(catalog, categoryName);
  const startMembers = tree.find((item) => item.id === id)?.categories.map((item) => item.id) ?? [];
  const startName = id ? categoryName(id) : "";
  const [name, setName] = useState(startName);
  const [members, setMembers] = useState(startMembers);
  const suggested = suggestColor(catalog.groups.filter((item) => item.id !== id).map((item) => item.color));
  const [picked, setPicked] = useState<string | null>(info?.color ?? null);
  const color = picked ?? suggested;
  const others = tree.flatMap((group) => group.categories).filter((category) => !members.includes(category.id));

  /** Today's app moves categories one by one; the engine takes the list with the group. */
  const moves = (group: string, added: string[], removed: string[]): Change[] => {
    const items = [...added.map((category) => ({ id: category, group })), ...removed.map((category) => ({ id: category, group: category }))];
    return items.length ? [{ type: "categories.update", items }] : [];
  };

  const save = () => {
    const trimmed = name.trim();
    const added = members.filter((item) => !startMembers.includes(item));
    const removed = startMembers.filter((item) => !members.includes(item));
    if (id) {
      const patch = { id, ...(trimmed !== startName ? { name: trimmed } : {}), ...(color !== info?.color ? { color } : {}) };
      const changes: Change[] = engine
        ? [{ type: "groups.update", items: [{ ...patch, ...(added.length || removed.length ? { categories: members } : {}) }] }]
        : [{ type: "groups.update", items: [patch] }, ...moves(id, added, removed)];
      page.change(changes, t("rules.saved"), page.close);
      return;
    }
    page.change({ type: "groups.create", items: [{ name: trimmed, color, ...(members.length ? { categories: members } : {}) }] }, t("rules.saved"), page.close);
  };

  return (
    <ResponsiveDialog open onOpenChange={(open) => !open && page.close()} title={t(info ? "auto.group.edit" : "auto.group.new")} className={dialog}>
      <form
        className="flex flex-col gap-3.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) save();
        }}
      >
        <label className="flex flex-col gap-1.5">
          <span className={label}>{t("auto.name")}</span>
          <input className={field} required maxLength={40} autoFocus={!id} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <div className="flex flex-col gap-1.5">
          <span className={label}>{t("auto.group.members")}</span>
          <ul className="flex flex-wrap gap-1.5">
            {members.map((item) => (
              <li key={item} className="flex min-h-8 items-center gap-1 rounded-full bg-muted py-0.5 pr-1 pl-3 text-ui font-medium">
                {categoryName(item)}
                {item !== id && (
                  <button
                    type="button"
                    className="grid size-7 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-muted-foreground hover:text-foreground max-md:size-9"
                    aria-label={t("auto.group.remove", { name: categoryName(item) })}
                    onClick={() => setMembers((old) => old.filter((other) => other !== item))}
                  >
                    <XIcon aria-hidden="true" className="size-3.5" />
                  </button>
                )}
                {item === id && <span className="w-2" />}
              </li>
            ))}
            <li>
              <Select value="" onValueChange={(item) => setMembers((old) => [...old, item])}>
                <SelectTrigger className="min-h-8 rounded-full border-0 bg-brand-soft font-semibold text-primary [&>svg]:hidden">
                  <span>+ {t("auto.group.add")}</span>
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {others.map((category) => (
                    <SelectItem key={category.id} value={category.id}>
                      {category.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </li>
          </ul>
        </div>
        <ColorPicker value={color} suggested={id ? undefined : suggested} onChange={setPicked} paletteOnly />
        <button type="submit" className={primary} disabled={busy || !name.trim()}>
          {t("auto.save")}
        </button>
      </form>
      {/* Built-in groups can be removed once the engine is there. */}
      {info && (engine || !info.builtIn) && (
        <div className="flex flex-col items-center gap-0.5">
          <button type="button" className={quiet} disabled={busy} onClick={() => page.change({ type: "groups.delete", ids: [info.id] }, t("rules.deleted"), page.dismiss)}>
            {t("auto.group.delete")}
          </button>
          <p className="text-xs text-muted-foreground">{t("auto.group.deleteHint")}</p>
        </div>
      )}
    </ResponsiveDialog>
  );
}
