"use client";

import { useMemo, useRef, useState } from "react";
import { useCatalog } from "@/lib/catalog-context";
import { useI18n } from "@/lib/i18n-context";
import { CloseIcon } from "@/components/icons";

interface CategoryPickerProps {
  /** Groups with the categories inside them; either a whole group or a single category can be excluded. */
  groups: { group: string; kids: string[] }[];
  selected: Set<string>;
  onToggle: (category: string) => void;
  onClear: () => void;
}

/** Autocomplete multi-select: type to filter, Enter/click to add, chips to remove. */
export function CategoryPicker({ groups, selected, onToggle, onClear }: CategoryPickerProps) {
  const { t, categoryName } = useI18n();
  const catalog = useCatalog();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);

  // Flat, ordered option list: a group row followed by its (indented) categories.
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const hit = (name: string) =>
      !needle || name.toLowerCase().includes(needle) || categoryName(name).toLowerCase().includes(needle);
    const result: { name: string; isChild: boolean }[] = [];
    groups.forEach(({ group, kids }) => {
      const groupSelected = selected.has(group);
      const groupHit = hit(group);
      const kidRows = groupSelected ? [] : kids.filter((kid) => !selected.has(kid) && (groupHit || hit(kid)));
      if (!groupSelected && (groupHit || kidRows.length > 0)) result.push({ name: group, isChild: false });
      kidRows.forEach((kid) => result.push({ name: kid, isChild: true }));
    });
    return result;
  }, [groups, selected, query, categoryName]);

  const active = Math.min(highlight, Math.max(matches.length - 1, 0));

  const pick = (category: string) => {
    onToggle(category);
    setQuery("");
    setHighlight(0);
    inputRef.current?.focus();
  };

  return (
    <div className="picker" onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setOpen(false)}>
      <div className="picker-box" onClick={() => inputRef.current?.focus()}>
        {[...selected].map((category) => (
          <span key={category} className="picker-chip">
            <span className="dot" style={{ background: catalog.color(category) }} />
            {categoryName(category)}
            <button
              type="button"
              aria-label={`${categoryName(category)} ✕`}
              onClick={(event) => {
                event.stopPropagation();
                onToggle(category);
              }}
            >
              <CloseIcon size={12} />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          value={query}
          placeholder={selected.size === 0 ? t("control.excludeCategories") : ""}
          aria-label={t("control.excludeCategories")}
          aria-expanded={open}
          role="combobox"
          aria-controls="category-picker-list"
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setQuery(event.target.value);
            setHighlight(0);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setOpen(true);
              setHighlight(Math.min(active + 1, matches.length - 1));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setHighlight(Math.max(active - 1, 0));
            } else if (event.key === "Enter") {
              event.preventDefault();
              if (matches[active]) pick(matches[active].name);
            } else if (event.key === "Escape") {
              setOpen(false);
            } else if (event.key === "Backspace" && query === "" && selected.size > 0) {
              onToggle([...selected].at(-1) as string);
            }
          }}
        />
        {selected.size > 0 && (
          <button
            type="button"
            className="picker-clear"
            aria-label={t("control.clearSelection")}
            title={t("control.clearSelection")}
            onClick={(event) => {
              event.stopPropagation();
              onClear();
            }}
          >
            {t("control.clearSelection")}
          </button>
        )}
      </div>

      {open && (
        <ul id="category-picker-list" className="picker-list" role="listbox">
          {matches.length === 0 && <li className="picker-empty">—</li>}
          {matches.map((option, index) => (
            <li
              key={option.name}
              role="option"
              aria-selected={index === active}
              className={index === active ? "active" : ""}
              style={option.isChild ? { paddingLeft: 30 } : { fontWeight: 600 }}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setHighlight(index)}
              onClick={() => pick(option.name)}
            >
              <span className="dot" style={{ background: catalog.color(option.name) }} />
              {categoryName(option.name)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
