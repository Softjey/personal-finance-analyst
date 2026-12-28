"use client";

/**
 * A rule by hand: conditions, exceptions and actions as rows, with how many operations it would
 * change before it is saved. Splitting a payment opens as a second view of the same dialog.
 */
import { XIcon } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { CategorySelect } from "@/components/automation/category-select";
import type { Conditions, RuleDraft } from "@/components/automation/contract";
import {
  ACTION_TYPES,
  draftOf,
  editorState,
  ENGINE_FIELDS,
  FIELDS,
  fits,
  isText,
  newAction,
  newRow,
  opsOf,
  splitList,
  type ActionRow,
  type ActionType,
  type ConditionRow,
  type EditorState,
  type Field,
  type Op,
} from "@/components/automation/model";
import { SplitView, type Debt } from "@/components/automation/split-view";
import { boxed, boxField, dialogWide, iconButton, primary, textAction } from "@/components/automation/ui";
import { useCount } from "@/components/automation/words";
import { send } from "@/components/manual/client";
import { describeConditions, describeSplit, type Names } from "@/components/personal/describe";
import type { PersonalData } from "@/components/personal/use-personal";
import { ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { formatDate, formatMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { createCatalog } from "@/lib/personal/catalog";
import type { RulePreview } from "@/lib/personal/preview";
import { cn } from "@/lib/utils";

export type { RuleDraft };

function Pick({ value, onChange, label, placeholder, options }: { value: string; onChange: (value: string) => void; label: string; placeholder?: string; options: { value: string; name: string }[] }) {
  return (
    <Select value={value || undefined} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className={cn(boxField, "border-0")}>
        <SelectValue placeholder={placeholder ?? "—"} />
      </SelectTrigger>
      <SelectContent className="max-h-72">
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function Remove({ label, onClick, hidden }: { label: string; onClick: () => void; hidden?: boolean }) {
  return (
    <button type="button" className={cn(iconButton, "size-8 max-md:size-9", hidden && "invisible")} aria-label={label} onClick={onClick}>
      <XIcon aria-hidden="true" className="size-4" />
    </button>
  );
}

/** «+ Умова»: opens the choice of what to add, and closes once one is picked. */
function AddMenu({ label, options }: { label: string; options: { key: string; name: string; pick: () => void }[] }) {
  return (
    <details>
      <summary className={cn(textAction, "flex min-h-7 list-none [&::-webkit-details-marker]:hidden")}>+ {label}</summary>
      <div className="flex flex-wrap gap-1.5 pt-1.5">
        {options.map((option) => (
          <button
            key={option.key}
            type="button"
            className="min-h-[30px] cursor-pointer rounded-full border-0 bg-card px-2.5 text-xs font-medium hover:bg-hover max-md:min-h-9"
            onClick={(event) => {
              event.currentTarget.closest("details")!.open = false;
              option.pick();
            }}
          >
            {option.name}
          </button>
        ))}
      </div>
    </details>
  );
}

/** The controls of one line of the editor, and the cross that drops it. */
function Line({ children, remove, className }: { children: ReactNode; remove: ReactNode; className: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <div className={cn("grid min-w-0 flex-1 gap-1.5", className)}>{children}</div>
      {remove}
    </div>
  );
}

export function RuleEditor({
  initial,
  ruleId,
  data,
  busy,
  onSave,
  onClose,
  onBack,
}: {
  initial?: RuleDraft;
  /** Set when an existing rule is edited. */
  ruleId?: string;
  data: PersonalData;
  busy: boolean;
  onSave: (rule: RuleDraft) => void;
  onClose: () => void;
  onBack?: () => void;
}) {
  const { t, categoryName } = useI18n();
  const count = useCount();
  const engine = data.ruleStats !== undefined;
  const catalog = useMemo(() => createCatalog(data.catalog), [data.catalog]);
  const debts: Debt[] = useMemo(() => data.accounts.filter((account) => account.type === "debt"), [data.accounts]);
  const targets = useMemo(
    () => [
      ...data.accounts.filter((account) => account.type !== "debt").map((account) => ({ value: account.id, name: account.name })),
      ...data.ownAccounts.map((account) => ({ value: account.id, name: `${account.name} (${t("rules.accounts.notImported")})` })),
    ],
    [data.accounts, data.ownAccounts, t]
  );

  const [state, setState] = useState<EditorState>(() => editorState(initial, new Set(debts.map((debt) => debt.id))));
  const [splitting, setSplitting] = useState(false);
  const [showing, setShowing] = useState(false);
  const [preview, setPreview] = useState<{ key: string; result: RulePreview | null }>({ key: "", result: null });

  const draft = draftOf(state);
  const key = draft ? JSON.stringify(draft) : "";
  useEffect(() => {
    if (!key) return;
    let stale = false;
    const timer = setTimeout(() => {
      void send("POST", "/api/personal/preview", { rule: JSON.parse(key) as RuleDraft, ruleId }).then((response) => {
        const result = (response as unknown as { preview?: RulePreview }).preview ?? null;
        if (!stale) setPreview({ key, result });
      });
    }, 400);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [key, ruleId]);
  const current = draft && preview.key === key ? preview.result : null;

  const names: Names = {
    t,
    category: categoryName,
    account: (id) => [...data.accounts, ...data.ownAccounts].find((account) => account.id === id)?.name ?? t("rules.accounts.unknown"),
  };

  const fields = FIELDS.filter((field) => engine || !ENGINE_FIELDS.has(field));
  const types = ACTION_TYPES.filter((type) => (engine || type !== "split") && (type !== "debt" || debts.length > 0));
  const setRows = (list: "conditions" | "exceptions", next: (rows: ConditionRow[]) => ConditionRow[]) => setState((old) => ({ ...old, [list]: next(old[list]) }));
  const setActions = (next: (rows: ActionRow[]) => ActionRow[]) => setState((old) => ({ ...old, actions: next(old.actions) }));
  /** What a list can still take: a field once, except the two that make a range. */
  const addable = (list: "conditions" | "exceptions") =>
    fields
      .filter((field) => field === "amount" || field === "date" || !state[list].some((row) => row.field === field))
      .map((field) => ({ key: field as string, name: t(`auto.field.${field}`), pick: () => setRows(list, (rows) => [...rows, newRow(field)]) }));
  const except = () => setRows("exceptions", (rows) => [...rows, newRow()]);

  const valueControl = (row: ConditionRow, change: (value: string) => void) => {
    const label = t(`auto.field.${row.field}`);
    if (row.field === "accountId") return <Pick label={label} value={row.value} onChange={change} options={data.accounts.map((account) => ({ value: account.id, name: account.name }))} />;
    if (row.field === "accountKind")
      return <Pick label={label} value={row.value} onChange={change} options={(["Personal", "Business"] as const).map((kind) => ({ value: kind, name: t(`auto.kind.${kind}`) }))} />;
    if (row.field === "currency") return <Pick label={label} value={row.value} onChange={change} options={SUPPORTED_CURRENCIES.map((currency) => ({ value: currency, name: currency }))} />;
    if (row.field === "direction") return <Pick label={label} value={row.value} onChange={change} options={(["out", "in"] as const).map((way) => ({ value: way, name: t(`auto.direction.${way}`) }))} />;
    return (
      <input
        className={boxField}
        aria-label={label}
        type={row.field === "date" ? "date" : "text"}
        inputMode={row.field === "amount" ? "decimal" : undefined}
        maxLength={500}
        placeholder={isText(row.field) ? t("auto.editor.several") : row.field === "dayOfMonth" ? "1, 15" : undefined}
        value={row.value}
        onChange={(event) => change(event.target.value)}
      />
    );
  };

  const conditionList = (list: "conditions" | "exceptions") =>
    state[list].map((row) => {
      const patch = (next: Partial<ConditionRow>) => setRows(list, (rows) => rows.map((item) => (item.key === row.key ? { ...item, ...next } : item)));
      return (
        <Line
          key={row.key}
          className="grid-cols-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)]"
          remove={<Remove label={t("auto.editor.removeCondition")} hidden={list === "conditions" && state.conditions.length === 1} onClick={() => setRows(list, (rows) => rows.filter((item) => item.key !== row.key))} />}
        >
          <Pick
            label={t("auto.editor.field")}
            value={row.field}
            onChange={(field) => patch({ field: field as Field, op: opsOf(field as Field)[0], value: "" })}
            // A rule made before the engine left keeps showing what it has.
            options={(fields.includes(row.field) ? fields : [...fields, row.field]).map((field) => ({ value: field, name: t(`auto.field.${field}`) }))}
          />
          <Pick
            label={t("auto.editor.op")}
            value={row.op}
            onChange={(op) => patch({ op: op as Op })}
            options={opsOf(row.field).map((op) => ({ value: op, name: t(row.field === "counterpartyAccount" ? "auto.op.endsWith" : `auto.op.${op}`) }))}
          />
          <div className="col-span-2 min-w-0 md:col-span-1">{valueControl(row, (value) => patch({ value }))}</div>
        </Line>
      );
    });

  const actionValue = (row: ActionRow, patch: (next: Partial<ActionRow>) => void) => {
    const label = t(`auto.action.${row.type}`);
    if (row.type === "category") return <CategorySelect catalog={catalog} label={label} value={row.value} onChange={(value) => patch({ value })} />;
    if (row.type === "transfer") return <Pick label={label} value={row.value} onChange={(value) => patch({ value })} options={targets} />;
    if (row.type === "debt") return <Pick label={label} value={row.value} placeholder={t("auto.editor.pickPerson")} onChange={(value) => patch({ value })} options={debts.map((debt) => ({ value: debt.id, name: debt.name }))} />;
    if (row.type === "merchant" || row.type === "note")
      return <input className={boxField} aria-label={label} maxLength={row.type === "note" ? 200 : 80} value={row.value} onChange={(event) => patch({ value: event.target.value })} />;
    if (row.type === "split") {
      const done = row.split?.every((part) => part.category || part.debtAccountId);
      return (
        <button type="button" className={cn(boxField, "cursor-pointer py-2 text-left font-medium text-primary")} onClick={() => setSplitting(true)}>
          {done && row.split ? describeSplit(row.split, names) : t("auto.editor.setUpSplit")}
        </button>
      );
    }
    return null;
  };

  const effect = !draft
    ? t("auto.editor.incomplete")
    : !current
      ? t("auto.editor.counting")
      : current.changed > 0 || !ruleId
        ? count("auto.editor.changes", current.changed)
        : count("auto.editor.matches", current.matched);

  const submit = (
    <button type="button" className={primary} disabled={busy || !draft} onClick={() => draft && onSave(draft)}>
      {t("auto.save")}
    </button>
  );

  const splitRow = state.actions.find((row) => row.type === "split");
  if (splitting && splitRow?.split) {
    const conditions: Conditions = draft?.conditions ?? { merchant: state.conditions.flatMap((row) => (row.field === "merchant" ? splitList(row.value) : [])) };
    const about = conditions.merchant?.length === 0 ? "" : describeConditions(conditions, names);
    const example = current?.sample[0]?.amount ?? null;
    return (
      // Closing the parts goes back to the rule they belong to.
      <ResponsiveDialog open onOpenChange={(open) => !open && setSplitting(false)} title={t("auto.split.title")} size="md" className={dialogWide}>
        {about && <p className="text-ui text-muted-foreground">{t("auto.split.if", { conditions: about })}</p>}
        <SplitView
          parts={splitRow.split}
          onChange={(split) => setActions((rows) => rows.map((row) => (row.key === splitRow.key ? { ...row, split } : row)))}
          catalog={catalog}
          debts={debts}
          example={example}
        />
        <p className="text-ui text-muted-foreground" aria-live="polite">
          {example !== null && `${t("auto.split.example", { amount: formatMoney(example, current!.sample[0].currency) })} `}
          {effect}
        </p>
        {submit}
      </ResponsiveDialog>
    );
  }

  const textUsed = state.conditions.some((row) => isText(row.field) && row.field !== "counterpartyAccount");
  // Splitting is always on offer: it takes the place of what else would decide where the money goes.
  const nextTypes = types.filter((type) => fits(type, state.actions) || (type === "split" && !state.actions.some((row) => row.type === "split")));
  return (
    <ResponsiveDialog open onOpenChange={(open) => !open && onClose()} onBack={onBack} title={t(ruleId ? "auto.editor.edit" : "auto.editor.new")} size="md" className={dialogWide}>
      <fieldset className={cn(boxed, "m-0 flex-none border-0")}>
        <legend className="float-left text-ui font-semibold">{t("auto.editor.if")}</legend>
        {conditionList("conditions")}
        {textUsed && state.wholeWords && (
          <label className="flex min-h-9 items-center gap-2 text-ui text-muted-foreground">
            <Checkbox checked onCheckedChange={() => setState((old) => ({ ...old, wholeWords: false }))} />
            {t("auto.editor.wholeWords")}
          </label>
        )}
        <AddMenu
          label={t("auto.editor.addCondition")}
          options={[
            ...addable("conditions"),
            ...(textUsed && !state.wholeWords ? [{ key: "words", name: t("auto.editor.wholeWords"), pick: () => setState((old) => ({ ...old, wholeWords: true })) }] : []),
            ...(engine && state.exceptions.length === 0 ? [{ key: "except", name: `${t("auto.editor.except")}…`, pick: except }] : []),
          ]}
        />
      </fieldset>

      {engine && state.exceptions.length === 0 && (
        <button type="button" className={cn(textAction, "min-h-0 flex-none self-start max-md:min-h-9")} onClick={except}>
          + {t("auto.editor.addExceptBlock")}
        </button>
      )}

      {state.exceptions.length > 0 && (
        <>
          <fieldset className={cn(boxed, "m-0 flex-none border-0")}>
            <legend className="float-left text-ui font-semibold">{t("auto.editor.except")}</legend>
            {conditionList("exceptions")}
            <AddMenu label={t("auto.editor.addException")} options={addable("exceptions")} />
          </fieldset>
          <p className="text-xs text-muted-foreground">{t("auto.editor.exceptHint")}</p>
        </>
      )}

      <fieldset className={cn(boxed, "m-0 flex-none border-0")}>
        <legend className="float-left text-ui font-semibold">{t("auto.editor.then")}</legend>
        {state.actions.map((row) => {
          const patch = (next: Partial<ActionRow>) => setActions((rows) => rows.map((item) => (item.key === row.key ? { ...item, ...next } : item)));
          const others = state.actions.filter((item) => item.key !== row.key);
          const options = ACTION_TYPES.filter((type) => type === row.type || (types.includes(type) && fits(type, others)));
          const value = actionValue(row, patch);
          return (
            <Line
              key={row.key}
              className="grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]"
              remove={<Remove label={t("auto.editor.removeAction")} hidden={state.actions.length === 1} onClick={() => setActions((rows) => rows.filter((item) => item.key !== row.key))} />}
            >
              <Pick
                label={t("auto.editor.action")}
                value={row.type}
                onChange={(type) => {
                  const { split } = newAction(type as ActionType);
                  patch({ type: type as ActionType, value: "", split });
                }}
                options={options.map((type) => ({ value: type, name: t(`auto.action.${type}`) }))}
              />
              <div className={cn("min-w-0", !value && "max-md:hidden")}>{value}</div>
            </Line>
          );
        })}
        {nextTypes.length > 0 && (
          <AddMenu
            label={t("auto.editor.addAction")}
            options={nextTypes.map((type) => ({
              key: type,
              name: t(`auto.action.${type}`),
              pick: () => {
                setActions((rows) => [...rows.filter((row) => fits(type, [row])), newAction(type)]);
                if (type === "split") setSplitting(true);
              },
            }))}
          />
        )}
      </fieldset>

      <div className="flex items-center justify-between gap-3 text-ui text-muted-foreground">
        <span aria-live="polite">{effect}</span>
        {current && current.sample.length > 0 && (
          <button type="button" className={textAction} aria-expanded={showing} onClick={() => setShowing((old) => !old)}>
            {t(showing ? "auto.editor.hide" : "auto.editor.show")}
          </button>
        )}
      </div>
      {current && current.manual > 0 && <p className="text-xs text-muted-foreground">{count("auto.editor.manual", current.manual)}</p>}
      {current?.conflicts.map((conflict) => {
        const rule = data.rules.find((item) => item.id === conflict.ruleId);
        return (
          rule && (
            <p key={conflict.ruleId} className="text-xs text-warn-ink">
              {count(conflict.wins === "this" ? "auto.editor.winsThis" : "auto.editor.winsOther", conflict.count, { n: data.rules.indexOf(rule) + 1 })}
            </p>
          )
        );
      })}
      {showing && current && (
        <ul className="flex max-h-60 flex-none flex-col divide-y overflow-y-auto">
          {current.sample.map((row) => (
            <li key={row.id} className="flex justify-between gap-3 py-2 text-ui">
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-semibold">{row.after.merchant}</span>
                <span className="text-xs text-muted-foreground">
                  {formatDate(row.date)} · {categoryName(row.before.category)}
                  {row.before.category !== row.after.category && ` → ${categoryName(row.after.category)}`}
                </span>
              </span>
              <span className="num flex-none">{formatMoney(row.amount, row.currency)}</span>
            </li>
          ))}
        </ul>
      )}
      {submit}
    </ResponsiveDialog>
  );
}
