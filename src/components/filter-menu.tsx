"use client";

/**
 * The one filter for "which of these": categories in their groups, or accounts. A button that says what
 * is chosen opens a menu (a sheet on a phone) with search, ticks and shortcuts.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ALL, isChosen, narrows, type Choice } from "@/lib/filters";
import { useI18n } from "@/lib/i18n-context";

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
    <label className="fmenu-label">
      <input
        type="checkbox"
        checked={checked}
        ref={(input) => {
          if (input) input.indeterminate = Boolean(mixed);
        }}
        onChange={(event) => onChange(event.target.checked)}
      />
      {children}
    </label>
  );
}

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
  const titleId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const offered = groups.flatMap((group) => group.options.map((option) => option.id));
  const needle = query.trim().toLowerCase();
  const hit = (name: string, id: string) => !needle || name.toLowerCase().includes(needle) || id.toLowerCase().includes(needle);
  const shown = groups
    .map((group) => ({ group, options: hit(group.name, group.id) ? group.options : group.options.filter((option) => hit(option.name, option.id)) }))
    .filter((item) => item.options.length > 0);

  useEffect(() => {
    const box = dialog.current;
    if (!open || !box || box.open) return;
    box.showModal();
    // Under the button on a wide screen; a phone gets a sheet from the bottom (see the styles).
    const place = () => {
      const anchor = button.current!.getBoundingClientRect();
      if (window.innerWidth <= 600) return box.removeAttribute("style");
      const top = Math.max(12, Math.min(anchor.bottom + 6, window.innerHeight - 420));
      box.style.top = `${top}px`;
      box.style.left = `${Math.max(12, Math.min(anchor.left, window.innerWidth - box.offsetWidth - 12))}px`;
      box.style.maxHeight = `${window.innerHeight - top - 12}px`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);

  const close = () => dialog.current?.close();

  // Arrows walk the ticks, so a long list does not take a Tab per control.
  const walk = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const boxes = [...dialog.current!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    if (!boxes.length) return;
    event.preventDefault();
    const active = document.activeElement!;
    let at = boxes.indexOf(active as HTMLInputElement);
    // From a row's "only" the walk goes on from that row.
    if (at < 0) at = boxes.filter((box) => box.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING).length - 1;
    const next = event.key === "ArrowDown" ? at + 1 : at < 0 ? boxes.length - 1 : at - 1;
    boxes[(next + boxes.length) % boxes.length].focus();
  };

  const only = (ids: string[], name: string) => (
    <button type="button" className="fmenu-only" aria-label={t("menu.onlyNamed", { name })} onClick={() => onChange({ mode: "only", names: ids })}>
      {t("menu.only")}
    </button>
  );
  const dot = (color?: string) => (color ? <span className="dot" style={{ background: color }} /> : null);
  const summary = summarize(value, groups);

  return (
    <>
      <button
        ref={button}
        type="button"
        className={`field fmenu-button ${narrows(value) ? "on" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={summary}
        onClick={() => setOpen(true)}
      >
        <span>{label}</span>
        <b>{summary}</b>
      </button>
      {open && (
        <dialog
          ref={dialog}
          className="fmenu"
          aria-labelledby={titleId}
          onClose={() => {
            setOpen(false);
            setQuery("");
            button.current?.focus();
          }}
          // A click on the dimmed page lands on the dialog itself.
          onClick={(event) => event.target === dialog.current && close()}
          onKeyDown={walk}
        >
          <div className="fmenu-body">
            <div className="fmenu-head">
              <h2 id={titleId}>{label}</h2>
              <button type="button" className="btn primary" onClick={close}>
                {t("menu.done")}
              </button>
            </div>
            <input type="search" className="fmenu-search" value={query} placeholder={t("menu.search")} aria-label={t("menu.search")} onChange={(event) => setQuery(event.target.value)} />
            <div className="chips">
              <button type="button" className="chip" onClick={() => onChange(ALL)}>
                {t("menu.all")}
              </button>
              <button type="button" className="chip" onClick={() => onChange({ mode: "only", names: [] })}>
                {t("menu.none")}
              </button>
              <button
                type="button"
                className="chip"
                onClick={() => onChange({ mode: value.mode === "only" ? "except" : "only", names: value.names })}
                disabled={!value.names.length}
              >
                {t("menu.invert")}
              </button>
            </div>
            <p className="sub" aria-live="polite">
              {t("menu.chosen", { summary })}
            </p>
            <ul className="fmenu-list">
              {shown.length === 0 && <li className="sub">{t("menu.empty")}</li>}
              {shown.map(({ group, options }) => {
                const ids = group.options.map((option) => option.id);
                const ticked = ids.filter((id) => isChosen(value, id)).length;
                // A group of one is one row, under the name of that one.
                const single = group.options.length === 1 && group.options[0].id === group.id;
                return (
                  <li key={group.id}>
                    <div className="fmenu-row group">
                      <Box checked={ticked === ids.length} mixed={ticked > 0 && ticked < ids.length} onChange={(on) => onChange(tick(value, ids, on, offered))}>
                        {dot(group.color)}
                        {group.name}
                      </Box>
                      {only(ids, group.name)}
                    </div>
                    {!single && (
                      <ul>
                        {options.map((option) => (
                          <li key={option.id} className="fmenu-row">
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
        </dialog>
      )}
    </>
  );
}
