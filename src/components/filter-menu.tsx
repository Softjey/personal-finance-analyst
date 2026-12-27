"use client";

/**
 * The one filter for "which of these": categories in their groups, or accounts. A button that says what
 * is chosen opens a menu (a sheet on a phone) with search, ticks and shortcuts.
 */
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDownIcon } from "lucide-react";
import { Chips, Dot } from "@/components/bits";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { ALL, isChosen, narrows, type Choice } from "@/lib/filters";
import { useI18n } from "@/lib/i18n-context";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

export interface Option {
  id: string;
  name: string;
  color?: string;
}

export interface OptionGroup {
  id: string;
  name: string;
  color?: string;
  /** What is ticked; a group that is itself the only option has just that one. */
  options: Option[];
}

/** What is chosen, in words short enough for a button or a chip. */
export function useChoiceSummary() {
  const { t } = useI18n();
  return (value: Choice, groups: OptionGroup[]): string => {
    if (!narrows(value)) return t("menu.summary.all");
    if (!value.names.length) return t("menu.summary.none");
    // A whole group reads as the group.
    let rest = value.names;
    const names: string[] = [];
    for (const group of groups) {
      if (group.options.length > 1 && group.options.every((option) => rest.includes(option.id))) {
        names.push(group.name);
        rest = rest.filter((id) => !group.options.some((option) => option.id === id));
      }
    }
    const all = new Map(groups.flatMap((group) => group.options).map((option) => [option.id, option.name]));
    names.push(...rest.map((id) => all.get(id) ?? id));
    const text = names.length > 2 ? null : names.join(", ");
    if (value.mode === "only") return text ?? t("menu.summary.count", { count: value.names.length });
    return text ? t("menu.summary.except", { names: text }) : t("menu.summary.exceptCount", { count: value.names.length });
  };
}

/** The choice after ticking or unticking `ids`. */
export const tick = (value: Choice, ids: string[], on: boolean, offered: string[]): Choice => {
  const listed = on === (value.mode === "only");
  const names = listed ? [...new Set([...value.names, ...ids])] : value.names.filter((name) => !ids.includes(name));
  const next: Choice = { mode: value.mode, names };
  // Everything ticked is "all": what appears later then belongs to it too.
  return offered.every((id) => isChosen(next, id)) ? ALL : next;
};

function Box({ checked, mixed, onChange, children }: { checked: boolean; mixed?: boolean; onChange: (on: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex min-h-9 min-w-0 flex-1 cursor-pointer items-center gap-[9px] text-ui [overflow-wrap:anywhere] max-sm:min-h-11">
      <Checkbox className="size-[17px]" checked={mixed ? "indeterminate" : checked} onCheckedChange={(state) => onChange(state === true)} />
      {children}
    </label>
  );
}

const row = "flex items-center gap-1.5 rounded-md px-1.5 hover:bg-hover focus-within:bg-hover";

export function FilterMenu({
  label,
  groups,
  value,
  onChange,
}: {
  label: string;
  groups: OptionGroup[];
  value: Choice;
  onChange: (value: Choice) => void;
}) {
  const { t } = useI18n();
  const summarize = useChoiceSummary();
  const content = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // A popover under the button on a wide screen; a phone gets a sheet from the bottom.
  const phone = useMediaQuery("(max-width: 600px)");

  const offered = groups.flatMap((group) => group.options.map((option) => option.id));
  const needle = query.trim().toLowerCase();
  const hit = (name: string, id: string) => !needle || name.toLowerCase().includes(needle) || id.toLowerCase().includes(needle);
  const shown = groups
    .map((group) => ({ group, options: hit(group.name, group.id) ? group.options : group.options.filter((option) => hit(option.name, option.id)) }))
    .filter((item) => item.options.length > 0);

  const change = (next: boolean) => {
    setOpen(next);
    if (!next) setQuery("");
  };

  // Arrows walk the ticks, so a long list does not take a Tab per control.
  const walk = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const boxes = [...(content.current?.querySelectorAll<HTMLButtonElement>('[role="checkbox"]') ?? [])];
    if (!boxes.length) return;
    event.preventDefault();
    const active = document.activeElement;
    let at = boxes.indexOf(active as HTMLButtonElement);
    // From a row's "only" the walk goes on from that row.
    if (at < 0 && active) at = boxes.filter((box) => box.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING).length - 1;
    const next = event.key === "ArrowDown" ? at + 1 : at < 0 ? boxes.length - 1 : at - 1;
    boxes[(next + boxes.length) % boxes.length].focus();
  };

  const only = (ids: string[], name: string) => (
    <Button variant="link" size="none" className="rounded-sm px-2 py-1.5 text-xs" aria-label={t("menu.onlyNamed", { name })} onClick={() => onChange({ mode: "only", names: ids })}>
      {t("menu.only")}
    </Button>
  );
  const dot = (color?: string) => (color ? <Dot color={color} /> : null);
  const summary = summarize(value, groups);

  const button = (
    <button
      ref={trigger}
      type="button"
      data-slot="filter-menu-trigger"
      className={cn(
        "relative flex min-w-0 cursor-pointer flex-col gap-0.5 rounded-lg border bg-subtle py-1.5 pr-7 pl-3 text-left outline-none focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-brand-soft",
        narrows(value) && "border-primary bg-brand-soft"
      )}
      aria-haspopup="dialog"
      aria-expanded={open}
      title={summary}
      onClick={() => change(true)}
    >
      <span className="text-2xs text-muted-foreground">{label}</span>
      <b className="block h-[22px] max-w-full truncate text-ui leading-[22px] font-semibold first-letter:uppercase">{summary}</b>
      <ChevronDownIcon aria-hidden="true" className="absolute right-2.5 bottom-[9px] size-3.5" />
    </button>
  );

  const body = (title: ReactNode) => (
    <div ref={content} className="flex min-h-0 flex-1 flex-col gap-2.5 p-3.5" onKeyDown={walk}>
      <div className="flex items-center justify-between gap-3">
        {title}
        <Button variant="default" onClick={() => change(false)}>
          {t("menu.done")}
        </Button>
      </div>
      <Input type="search" value={query} placeholder={t("menu.search")} aria-label={t("menu.search")} onChange={(event) => setQuery(event.target.value)} />
      <Chips>
        <Button variant="chip" size="chip" onClick={() => onChange(ALL)}>
          {t("menu.all")}
        </Button>
        <Button variant="chip" size="chip" onClick={() => onChange({ mode: "only", names: [] })}>
          {t("menu.none")}
        </Button>
        <Button variant="chip" size="chip" onClick={() => onChange({ mode: value.mode === "only" ? "except" : "only", names: value.names })} disabled={!value.names.length}>
          {t("menu.invert")}
        </Button>
      </Chips>
      <p className="text-ui text-muted-foreground" aria-live="polite">
        {t("menu.chosen", { summary })}
      </p>
      <ul className="-mx-1.5 min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {shown.length === 0 && <li className="px-1.5 text-ui text-muted-foreground">{t("menu.empty")}</li>}
        {shown.map(({ group, options }) => {
          const ids = group.options.map((option) => option.id);
          const ticked = ids.filter((id) => isChosen(value, id)).length;
          // A group of one is one row, under the name of that one.
          const single = group.options.length === 1 && group.options[0].id === group.id;
          return (
            <li key={group.id}>
              <div className={cn(row, "font-semibold")}>
                <Box checked={ticked === ids.length} mixed={ticked > 0 && ticked < ids.length} onChange={(on) => onChange(tick(value, ids, on, offered))}>
                  {dot(group.color)}
                  {group.name}
                </Box>
                {only(ids, group.name)}
              </div>
              {!single && (
                <ul className="pl-[26px]">
                  {options.map((option) => (
                    <li key={option.id} className={row}>
                      <Box checked={isChosen(value, option.id)} onChange={(on) => onChange(tick(value, [option.id], on, offered))}>
                        {dot(option.color)}
                        {option.name}
                      </Box>
                      {only([option.id], option.name)}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );

  const heading = "text-[15px] font-semibold";

  if (phone) {
    return (
      <>
        {button}
        <Sheet open={open} onOpenChange={change}>
          <SheetContent
            className="h-[min(85dvh,640px)] max-h-[85dvh]"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              trigger.current?.focus();
            }}
          >
            {body(<SheetTitle className={heading}>{label}</SheetTitle>)}
          </SheetContent>
        </Sheet>
      </>
    );
  }

  // Modal: the focus stays in the menu, and a click outside only closes it.
  return (
    <Popover open={open} onOpenChange={change} modal>
      <PopoverTrigger asChild>{button}</PopoverTrigger>
      <PopoverContent aria-label={label} className="flex max-h-[var(--radix-popover-content-available-height)] w-[min(360px,calc(100vw-24px))] flex-col">
        {body(<h2 className={heading}>{label}</h2>)}
      </PopoverContent>
    </Popover>
  );
}
