"use client";

/** Categories by group: rename, recolour, regroup, hide, add. */
import { useState } from "react";
import { CategoryOptions, editForm, editGrid, editInput, editSelect, Field } from "@/components/manual/fields";
import { useAccountOnly } from "@/components/manual/client";
import type { PersonalData, usePersonal } from "@/components/personal/use-personal";
import { Chips, Dot, editList } from "@/components/bits";
import { item as row, itemName, note, section, sectionTitle } from "@/components/personal/styles";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { formatNumber } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { createCatalog, PROTECTED_CATEGORIES } from "@/lib/personal/catalog";

type Editing =
  | { kind: "category"; id: string | null }
  | { kind: "group"; id: string | null }
  | { kind: "hide"; id: string }
  | { kind: "remove"; id: string }
  | null;

type Apply = ReturnType<typeof usePersonal>["apply"];

export function CategoriesSection({ data, apply, busy }: { data: PersonalData; apply: Apply; busy: boolean }) {
  const { t, categoryName } = useI18n();
  const accountOnly = useAccountOnly();
  const [editing, setEditing] = useState<Editing>(null);
  const catalog = createCatalog(data.catalog);
  const listed = catalog.categories.filter((item) => !item.removed);
  const groups = [...new Set(listed.map((item) => item.group))];
  // Own groups without categories yet.
  for (const group of catalog.groups) if (!group.builtIn && !groups.includes(group.id)) groups.push(group.id);

  const open = (next: Editing) => accountOnly(() => setEditing(next));
  const close = () => setEditing(null);
  const run = (...args: Parameters<Apply>) => void apply(...args).then((ok) => ok && close());

  return (
    <Card className={section}>
      <h2 className={sectionTitle}>{t("rules.categories.title")}</h2>
      <p className={note}>{t("rules.categories.hint")}</p>
      <Chips>
        <Button variant="default" onClick={() => open({ kind: "category", id: null })}>
          + {t("rules.categories.add")}
        </Button>
        <Button onClick={() => open({ kind: "group", id: null })}>
          + {t("rules.groups.add")}
        </Button>
      </Chips>
      {editing?.kind === "category" && editing.id === null && (
        <CategoryForm data={data} onCancel={close} busy={busy} onSave={(item) => run({ type: "categories.create", items: [item] }, t("rules.saved"))} />
      )}
      {editing?.kind === "group" && editing.id === null && (
        <GroupForm onCancel={close} busy={busy} onSave={(item) => run({ type: "groups.create", items: [item] }, t("rules.saved"))} />
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,420px),1fr))] items-start gap-x-6 gap-y-3">
        {groups.map((groupId) => {
          const members = listed.filter((item) => item.group === groupId);
          const group = catalog.group(groupId);
          const solo = members.length === 1 && members[0].id === groupId;
          return (
            <div key={groupId} className="min-w-0">
              {!solo && (
                <div className="flex flex-wrap items-center gap-2">
                  <Dot color={catalog.color(groupId)} />
                  <strong>{categoryName(groupId)}</strong>
                  <Button onClick={() => open({ kind: "group", id: groupId })}>
                    {t("edit.edit")}
                  </Button>
                  {group && !group.builtIn && (
                    <Button disabled={busy} onClick={() => accountOnly(() => run({ type: "groups.delete", ids: [groupId] }, t("rules.deleted")))}>
                      {t("edit.delete")}
                    </Button>
                  )}
                </div>
              )}
              {editing?.kind === "group" && editing.id === groupId && (
                <GroupForm
                  initial={{ name: categoryName(groupId), color: catalog.color(groupId) }}
                  onCancel={close}
                  busy={busy}
                  onSave={({ name, color }) =>
                    run({ type: "groups.update", items: [{ id: groupId, ...(name !== categoryName(groupId) ? { name } : {}), color }] }, t("rules.saved"))
                  }
                />
              )}
              <ul className={editList}>
                {members.map((item) => (
                  <li key={item.id} className={row}>
                    <Dot color={item.color} />
                    <span className={`flex flex-col ${itemName}`}>
                      <strong>{categoryName(item.id)}</strong>
                      <span className={note}>
                        {t("rules.categories.count", { count: formatNumber(data.counts[item.id] ?? 0) })}
                        {item.hidden &&
                          ` · ${item.replacedBy ? t("rules.categories.hiddenMoved", { category: categoryName(item.replacedBy) }) : t("rules.categories.hidden")}`}
                      </span>
                    </span>
                    <span className="flex flex-wrap gap-2">
                      <Button aria-label={t("edit.editRow", { name: categoryName(item.id) })} onClick={() => open({ kind: "category", id: item.id })}>
                        {t("edit.edit")}
                      </Button>
                      {!PROTECTED_CATEGORIES.has(item.id) &&
                        (item.hidden ? (
                          <Button
                            
                            disabled={busy}
                            onClick={() => accountOnly(() => run({ type: "categories.update", items: [{ id: item.id, hidden: false }] }, t("rules.saved")))}
                          >
                            {t("rules.categories.show")}
                          </Button>
                        ) : (
                          <Button onClick={() => open({ kind: "hide", id: item.id })}>
                            {t("rules.categories.hide")}
                          </Button>
                        ))}
                      {!item.builtIn && (
                        <Button onClick={() => open({ kind: "remove", id: item.id })}>
                          {t("edit.delete")}
                        </Button>
                      )}
                    </span>
                    {editing?.kind === "category" && editing.id === item.id && (
                      <CategoryForm
                        data={data}
                        initial={{ name: categoryName(item.id), group: item.group === item.id ? "" : item.group, color: item.color }}
                        builtIn={item.builtIn && item.name !== null}
                        onReset={() => run({ type: "categories.update", items: [{ id: item.id, name: null, group: null, color: null }] }, t("rules.saved"))}
                        onCancel={close}
                        busy={busy}
                        onSave={({ name, group: next, color }) =>
                          run(
                            {
                              type: "categories.update",
                              items: [{ id: item.id, ...(name !== categoryName(item.id) ? { name } : {}), group: next ?? null, color }],
                            },
                            t("rules.saved")
                          )
                        }
                      />
                    )}
                    {(editing?.kind === "hide" || editing?.kind === "remove") && editing.id === item.id && (
                      <MoveForm
                        id={item.id}
                        remove={editing.kind === "remove"}
                        count={data.counts[item.id] ?? 0}
                        busy={busy}
                        onCancel={close}
                        onSave={(target) =>
                          run(
                            editing.kind === "remove"
                              ? { type: "categories.delete", items: [{ id: item.id, moveTo: target! }] }
                              : { type: "categories.update", items: [{ id: item.id, hidden: true, replacedBy: target }] },
                            t("rules.saved")
                          )
                        }
                      />
                    )}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function CategoryForm({
  data,
  initial,
  builtIn,
  busy,
  onSave,
  onReset,
  onCancel,
}: {
  data: PersonalData;
  initial?: { name: string; group: string; color: string };
  /** A renamed built-in category can go back to how it was. */
  builtIn?: boolean;
  busy: boolean;
  onSave: (item: { name: string; group?: string; color: string }) => void;
  onReset?: () => void;
  onCancel: () => void;
}) {
  const { t, categoryName } = useI18n();
  const [name, setName] = useState(initial?.name ?? "");
  const [group, setGroup] = useState(initial?.group ?? "");
  const [color, setColor] = useState(initial?.color ?? "#64748b");
  const catalog = createCatalog(data.catalog);
  return (
    <form
      data-slot="edit-form"
      className={editForm}
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ name: name.trim(), ...(group ? { group } : {}), color });
      }}
    >
      <div className={editGrid}>
        <Field label={t("rules.categories.name")}>
          <input className={editInput} required maxLength={40} value={name} autoFocus onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label={t("rules.categories.group")}>
          <NativeSelect variant="bare" wrapperClassName="w-full" className={editSelect} value={group} onChange={(event) => setGroup(event.target.value)}>
            <option value="">{t("rules.categories.noGroup")}</option>
            {catalog.groups.map((item) => (
              <option key={item.id} value={item.id}>
                {categoryName(item.id)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label={t("rules.categories.color")}>
          <input className={editInput} type="color" value={color} onChange={(event) => setColor(event.target.value)} />
        </Field>
      </div>
      <Chips>
        <Button type="submit" variant="default" disabled={busy || !name.trim()}>
          {t("edit.save")}
        </Button>
        {builtIn && (
          <Button disabled={busy} onClick={onReset}>
            {t("rules.categories.reset")}
          </Button>
        )}
        <Button onClick={onCancel}>
          {t("edit.cancel")}
        </Button>
      </Chips>
    </form>
  );
}

function GroupForm({
  initial,
  busy,
  onSave,
  onCancel,
}: {
  initial?: { name: string; color: string };
  busy: boolean;
  onSave: (item: { name: string; color: string }) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(initial?.name ?? "");
  const [color, setColor] = useState(initial?.color ?? "#64748b");
  return (
    <form
      data-slot="edit-form"
      className={editForm}
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ name: name.trim(), color });
      }}
    >
      <div className={editGrid}>
        <Field label={t("rules.groups.name")}>
          <input className={editInput} required maxLength={40} value={name} autoFocus onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label={t("rules.categories.color")}>
          <input className={editInput} type="color" value={color} onChange={(event) => setColor(event.target.value)} />
        </Field>
      </div>
      <Chips>
        <Button type="submit" variant="default" disabled={busy || !name.trim()}>
          {t("edit.save")}
        </Button>
        <Button onClick={onCancel}>
          {t("edit.cancel")}
        </Button>
      </Chips>
    </form>
  );
}

/** Hiding or removing a category: where its transactions go. */
function MoveForm({
  id,
  remove,
  count,
  busy,
  onSave,
  onCancel,
}: {
  id: string;
  remove: boolean;
  count: number;
  busy: boolean;
  onSave: (target: string | null) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const [target, setTarget] = useState(remove ? "Other Expense" : "");
  return (
    <form
      data-slot="edit-form"
      className={editForm}
      onSubmit={(event) => {
        event.preventDefault();
        onSave(target || null);
      }}
    >
      <p className={note}>{t(remove ? "rules.categories.removeText" : "rules.categories.hideText", { count: formatNumber(count) })}</p>
      <Field label={t("rules.categories.moveTo")}>
        <NativeSelect variant="bare" wrapperClassName="w-full" className={editSelect} value={target} onChange={(event) => setTarget(event.target.value)}>
          {!remove && <option value="">{t("rules.categories.keepThere")}</option>}
          <CategoryOptions />
        </NativeSelect>
      </Field>
      <Chips>
        <Button type="submit" variant="default" disabled={busy || target === id || target === "Internal Transfer"}>
          {t(remove ? "edit.delete" : "rules.categories.hide")}
        </Button>
        <Button onClick={onCancel}>
          {t("edit.cancel")}
        </Button>
      </Chips>
    </form>
  );
}
