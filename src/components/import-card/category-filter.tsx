/**
 * The category picker of the card: the two-level tree of the Operations page (same logic,
 * `lib/category-tree`), drawn without the app's components so that it also runs inside an assistant.
 */
import { useState } from "react";
import { noneTicked, allTicked, searchTree, setTicks, tickOf, type TreeGroup, type Tick } from "@/lib/category-tree";
import { isChosen, type Choice } from "@/lib/filters";
import { fill, type CardStrings } from "@/lib/import/chat/strings";

interface Props {
  tree: TreeGroup[];
  value: Choice;
  onChange: (value: Choice) => void;
  t: CardStrings;
  /** What closes the picker, kept under the list. */
  children?: React.ReactNode;
}

function Check({ tick, onChange }: { tick: Tick; onChange: () => void }) {
  return (
    <input
      type="checkbox"
      checked={tick === "all"}
      ref={(node) => {
        if (node) node.indeterminate = tick === "some";
      }}
      onChange={onChange}
    />
  );
}

export function CategoryFilter({ tree, value, onChange, t, children }: Props) {
  const [query, setQuery] = useState("");
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const all = tree.flatMap((group) => group.categories.map((category) => category.id));
  const ticked = all.filter((id) => isChosen(value, id)).length;
  const shown = searchTree(tree, query);
  const toggle = (id: string) =>
    setOpened((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <div className="imp-tree">
      <div className="imp-tree-head">
        <strong>{ticked === all.length ? t.treeAll : fill(t.treeSome, { count: ticked, total: all.length })}</strong>
        <button type="button" className="imp-link" onClick={() => onChange(ticked === all.length ? noneTicked() : allTicked())}>
          {ticked === all.length ? t.treeClear : t.treeSelect}
        </button>
      </div>
      <input type="search" className="imp-search" value={query} placeholder={t.treeSearch} aria-label={t.treeSearch} onChange={(event) => setQuery(event.target.value)} />
      <ul className="imp-box">
        {shown.map((group) => {
          const full = tree.find((item) => item.id === group.id) ?? group;
          const ids = full.categories.map((category) => category.id);
          const tick = tickOf(value, ids);
          // A group that is one category of the same name is one line.
          const single = ids.length === 1 && full.categories[0]!.name === group.name;
          const open = Boolean(query.trim()) || opened.has(group.id);
          return (
            <li key={group.id}>
              <div className="imp-tree-row">
                <label>
                  <Check tick={tick} onChange={() => onChange(setTicks(value, ids, tick !== "all"))} />
                  <span className="imp-dot" style={{ background: group.color }} />
                  <span className="imp-name">{group.name}</span>
                  {!single && <span className="imp-muted">{ids.length}</span>}
                </label>
                {!single && (
                  <button type="button" className="imp-expand" aria-expanded={open} aria-label={fill(t.treeExpand, { name: group.name })} onClick={() => toggle(group.id)}>
                    <span aria-hidden="true">{open ? "⌃" : "⌄"}</span>
                  </button>
                )}
              </div>
              {!single && open && (
                <ul className="imp-tree-sub">
                  {group.categories.map((category) => (
                    <li key={category.id}>
                      <label>
                        <Check tick={isChosen(value, category.id) ? "all" : "none"} onChange={() => onChange(setTicks(value, [category.id], !isChosen(value, category.id)))} />
                        <span className="imp-name">{category.name}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
        {shown.length === 0 && <li className="imp-muted imp-pad">{t.treeEmpty}</li>}
      </ul>
      {children}
    </div>
  );
}
