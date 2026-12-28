/**
 * The pure part of the page: a rule as rows of the editor and back, the short name of a rule, and
 * what counts for a category. No React, so it is tested on its own.
 */
import type { Lang } from "@/lib/i18n";
import type { Actions, AutoRule, Conditions, RuleDraft, SplitPart } from "./contract";

export type Plural = "one" | "few" | "many";

export const plural = (lang: Lang, count: number): Plural => {
  const rule = new Intl.PluralRules(lang).select(count);
  return rule === "one" || rule === "few" ? rule : "many";
};

/* ---------- Conditions as rows ---------- */

export const TEXT_FIELDS = ["merchant", "description", "text", "counterparty", "counterpartyAccount"] as const;
export type TextField = (typeof TEXT_FIELDS)[number];
export type Field = TextField | "accountId" | "accountKind" | "currency" | "direction" | "amount" | "date" | "dayOfMonth";
export const FIELDS: readonly Field[] = [...TEXT_FIELDS, "accountId", "accountKind", "currency", "direction", "amount", "date", "dayOfMonth"];
/** Conditions the app only understands once the automation engine is in. */
export const ENGINE_FIELDS: ReadonlySet<Field> = new Set(["accountKind", "dayOfMonth"]);

export type Op = "contains" | "is" | "more" | "less" | "from" | "to";

export const opsOf = (field: Field): Op[] =>
  field === "amount" ? ["more", "less"] : field === "date" ? ["from", "to"] : (TEXT_FIELDS as readonly string[]).includes(field) ? ["contains"] : ["is"];

export const isText = (field: Field): field is TextField => (TEXT_FIELDS as readonly string[]).includes(field);

export interface ConditionRow {
  key: number;
  field: Field;
  op: Op;
  value: string;
  /** Exceptions only: rows with one number make one exception. */
  group: number;
}

let nextKey = 1;
export const newRow = (field: Field = "merchant", value = ""): ConditionRow => {
  const key = nextKey++;
  return { key, field, op: opsOf(field)[0], value, group: -key };
};

/** Alternatives are typed with ";" between them: shop names often hold commas. */
export const splitList = (value: string): string[] => value.split(";").map((part) => part.trim()).filter(Boolean);

const rowsOf = (conditions: Conditions, group: number): ConditionRow[] => {
  const rows: ConditionRow[] = [];
  const add = (field: Field, value: string, op?: Op) => rows.push({ ...newRow(field, value), ...(op ? { op } : {}), group });
  for (const field of TEXT_FIELDS) if (conditions[field]) add(field, conditions[field].join("; "));
  if (conditions.accountId) add("accountId", conditions.accountId);
  if (conditions.accountKind) add("accountKind", conditions.accountKind);
  if (conditions.currency) add("currency", conditions.currency);
  if (conditions.direction) add("direction", conditions.direction);
  if (conditions.amountMin !== undefined) add("amount", String(conditions.amountMin), "more");
  if (conditions.amountMax !== undefined) add("amount", String(conditions.amountMax), "less");
  if (conditions.dateFrom) add("date", conditions.dateFrom, "from");
  if (conditions.dateTo) add("date", conditions.dateTo, "to");
  if (conditions.dayOfMonth) add("dayOfMonth", conditions.dayOfMonth.join(", "));
  return rows;
};

export const conditionRows = (conditions: Conditions): ConditionRow[] => rowsOf(conditions, 0);
export const exceptionRows = (conditions: Conditions): ConditionRow[] => (conditions.except ?? []).flatMap((item, index) => rowsOf(item, index + 1));

/** Days such as "1, 15"; null when something in it is not a day. */
const days = (value: string): number[] | null => {
  const parts = value.split(/[,;\s]+/).filter(Boolean).map(Number);
  return parts.every((day) => Number.isInteger(day) && day >= 1 && day <= 31) ? [...new Set(parts)] : null;
};

/** Rows of one kind become one list. Null when a filled row cannot be understood; empty rows are skipped. */
export const conditionsOf = (rows: readonly ConditionRow[]): Conditions | null => {
  const out: Conditions = {};
  for (const { field, op, value } of rows) {
    const text = value.trim();
    if (!text) continue;
    if (isText(field)) {
      const values = splitList(text);
      if (field === "counterpartyAccount" && !values.every((item) => /\d{4}/.test(item))) return null;
      out[field] = [...(out[field] ?? []), ...values];
    } else if (field === "amount") {
      const amount = Number(text.replace(/\s/g, "").replace(",", "."));
      if (!Number.isFinite(amount) || amount < 0) return null;
      out[op === "less" ? "amountMax" : "amountMin"] = amount;
    } else if (field === "date") {
      out[op === "to" ? "dateTo" : "dateFrom"] = text;
    } else if (field === "dayOfMonth") {
      const list = days(text);
      if (!list) return null;
      out.dayOfMonth = [...new Set([...(out.dayOfMonth ?? []), ...list])];
    } else if (field === "accountId") out.accountId = text;
    else if (field === "accountKind") out.accountKind = text as Conditions["accountKind"];
    else if (field === "currency") out.currency = text;
    else out.direction = text as "in" | "out";
  }
  return out;
};

const real = (conditions: Conditions): boolean => Object.keys(conditions).some((key) => !["wholeWords", "anywhere", "except"].includes(key));

/* ---------- Actions as rows ---------- */

export type ActionType = "category" | "merchant" | "transfer" | "notTransfer" | "split" | "debt" | "exclude" | "note";
export const ACTION_TYPES: readonly ActionType[] = ["category", "merchant", "transfer", "notTransfer", "split", "debt", "exclude", "note"];

export interface ActionRow {
  key: number;
  type: ActionType;
  value: string;
  split?: SplitPart[];
}

export const newAction = (type: ActionType, value = ""): ActionRow => ({
  key: nextKey++,
  type,
  value,
  ...(type === "split" ? { split: [{ percent: 50, category: "" }, { percent: 50, category: "" }] } : {}),
});

/** A transfer, a debt, a split and a category each decide where the money went, so only one of them. */
const DECIDES: Record<ActionType, readonly ActionType[]> = {
  category: ["transfer", "debt", "split"],
  notTransfer: ["transfer", "debt", "split"],
  transfer: ["category", "notTransfer", "debt", "split"],
  debt: ["category", "notTransfer", "transfer", "split"],
  split: ["category", "notTransfer", "transfer", "debt"],
  merchant: [],
  exclude: [],
  note: [],
};

/** Whether an action can be added beside the others. */
export const fits = (type: ActionType, rows: readonly ActionRow[]): boolean =>
  rows.every((row) => row.type !== type && !DECIDES[type].includes(row.type));

export const actionRows = (actions: Actions, debtIds: ReadonlySet<string>): ActionRow[] => {
  const rows: ActionRow[] = [];
  if (actions.category) rows.push(newAction("category", actions.category));
  if (actions.split) rows.push({ ...newAction("split"), split: actions.split });
  if (actions.transferAccountId) rows.push(newAction(debtIds.has(actions.transferAccountId) ? "debt" : "transfer", actions.transferAccountId));
  if (actions.notTransfer) rows.push(newAction("notTransfer"));
  if (actions.merchant) rows.push(newAction("merchant", actions.merchant));
  if (actions.exclude) rows.push(newAction("exclude"));
  if (actions.note) rows.push(newAction("note", actions.note));
  return rows;
};

/* ---------- Split ---------- */

export type SplitMode = "percent" | "amount";
export const splitMode = (parts: readonly SplitPart[]): SplitMode => (parts.some((part) => part.percent !== undefined) ? "percent" : "amount");

export const percentTotal = (parts: readonly SplitPart[]): number => Math.round(parts.reduce((sum, part) => sum + (part.percent ?? 0), 0) * 100) / 100;

export const splitValid = (parts: readonly SplitPart[]): boolean => {
  if (parts.length < 2 || parts.length > 10) return false;
  if (!parts.every((part) => Boolean(part.category) !== Boolean(part.debtAccountId))) return false;
  if (splitMode(parts) === "percent") return parts.every((part) => (part.percent ?? 0) > 0) && percentTotal(parts) === 100;
  return parts.filter((part) => part.rest).length <= 1 && parts.every((part) => part.rest === true || (part.amount ?? 0) > 0);
};

/** The other way of dividing: equal percentages, or empty amounts with the last part taking the rest. */
export const switchMode = (parts: readonly SplitPart[], mode: SplitMode): SplitPart[] => {
  const share = Math.floor(100 / parts.length);
  return parts.map(({ category, debtAccountId }, index) => {
    const to = debtAccountId ? { debtAccountId } : { category: category ?? "" };
    const last = index === parts.length - 1;
    if (mode === "percent") return { ...to, percent: last ? 100 - share * index : share };
    return last ? { ...to, rest: true } : { ...to, amount: 0 };
  });
};

/* ---------- The whole rule ---------- */

export interface EditorState {
  conditions: ConditionRow[];
  exceptions: ConditionRow[];
  actions: ActionRow[];
  /** Kept from the rule being edited. */
  wholeWords: boolean;
  anywhere: boolean;
  /** How the texts of each exception match, by its group: the editor has no rows for this. */
  exceptionMatching: Record<number, Pick<Conditions, "wholeWords" | "anywhere">>;
}

export const editorState = (initial: RuleDraft | undefined, debtIds: ReadonlySet<string>): EditorState => ({
  conditions: initial ? conditionRows(initial.conditions) : [newRow()],
  exceptions: initial ? exceptionRows(initial.conditions) : [],
  actions: initial ? actionRows(initial.actions, debtIds) : [newAction("category")],
  wholeWords: initial?.conditions.wholeWords ?? false,
  anywhere: initial?.conditions.anywhere ?? false,
  exceptionMatching: Object.fromEntries(
    (initial?.conditions.except ?? []).map(({ wholeWords, anywhere }, index) => [
      index + 1,
      { ...(wholeWords && { wholeWords }), ...(anywhere && { anywhere }) },
    ])
  ),
});

/** The rule the editor holds, or null while something is missing. */
export const draftOf = (state: EditorState): RuleDraft | null => {
  const conditions = conditionsOf(state.conditions);
  if (!conditions || !real(conditions)) return null;
  const groups = new Map<number, ConditionRow[]>();
  for (const row of state.exceptions) groups.set(row.group, [...(groups.get(row.group) ?? []), row]);
  const except: Conditions[] = [];
  for (const [group, rows] of groups) {
    const exception = conditionsOf(rows);
    if (!exception) return null;
    if (real(exception)) except.push({ ...exception, ...state.exceptionMatching[group] });
  }
  const hasText = TEXT_FIELDS.some((field) => conditions[field]);
  if (state.wholeWords && hasText) conditions.wholeWords = true;
  else if (state.anywhere) conditions.anywhere = true;
  if (except.length) conditions.except = except;

  const actions: Actions = {};
  for (const { type, value, split } of state.actions) {
    const text = value.trim();
    if (type === "notTransfer") actions.notTransfer = true;
    else if (type === "exclude") actions.exclude = true;
    else if (type === "split") {
      if (!split || !splitValid(split)) return null;
      actions.split = split;
    } else if (!text) return null;
    else if (type === "category") actions.category = text;
    else if (type === "merchant") actions.merchant = text;
    else if (type === "note") actions.note = text;
    else actions.transferAccountId = text;
  }
  return Object.keys(actions).length ? { conditions, actions } : null;
};

/* ---------- Names and counts ---------- */

/** What a rule is about, in the person's own words: the first of its texts. */
export const subjectOf = (conditions: Conditions): string | null =>
  (["merchant", "text", "counterparty", "description"] as const).map((field) => conditions[field]?.[0]).find(Boolean) ?? null;

export const categoriesOf = (actions: Actions): string[] => [
  ...(actions.category ? [actions.category] : []),
  ...(actions.split?.flatMap((part) => (part.category ? [part.category] : [])) ?? []),
];

export const rulesOfCategory = (rules: readonly AutoRule[], id: string): AutoRule[] => rules.filter((rule) => categoriesOf(rule.actions).includes(id));

/** The list with one rule moved to another place. */
export const move = <T>(list: readonly T[], from: number, to: number): T[] => {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
  return next;
};
