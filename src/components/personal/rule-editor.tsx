"use client";

/** A rule as a form, with what it would change shown before it is saved. */
import { LABEL_LIMITS, labelName } from "@/lib/labels";
import { ChevronRightIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { send } from "@/components/manual/client";
import { CategoryOptions, editForm, editGrid, editInput, editSelect, Field } from "@/components/manual/fields";
import { note as sub, toggleRow } from "@/components/personal/styles";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { NativeSelect } from "@/components/ui/native-select";
import { describeActions, describeConditions, type Names } from "@/components/personal/describe";
import type { PersonalData } from "@/components/personal/use-personal";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { formatDate, formatMoney, formatNumber } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import type { RulePreview } from "@/lib/personal/preview";
import type { Rule, RuleActions, RuleConditions } from "@/lib/personal/types";

export interface RuleDraft {
  conditions: RuleConditions;
  actions: RuleActions;
}

const TEXT_FIELDS = ["text", "merchant", "counterparty", "description", "counterpartyAccount"] as const;
type TextField = (typeof TEXT_FIELDS)[number];
type Outcome = "category" | "transfer" | "notTransfer" | "none";

/** Alternatives are typed with ";" between them: merchant names often hold commas. */
const split = (value: string): string[] => value.split(";").map((part) => part.trim()).filter(Boolean);

const outcomeOf = (actions: RuleActions): Outcome =>
  actions.transferAccountId ? "transfer" : actions.notTransfer ? "notTransfer" : actions.category ? "category" : "none";

export function RuleEditor({
  initial,
  ruleId,
  data,
  busy,
  onSave,
  onCancel,
}: {
  initial?: RuleDraft;
  /** Set when an existing rule is edited. */
  ruleId?: string;
  data: PersonalData;
  busy: boolean;
  onSave: (rule: RuleDraft) => void;
  onCancel: () => void;
}) {
  const { t, categoryName } = useI18n();
  const start = initial?.conditions ?? {};
  const [field, setField] = useState<TextField>(TEXT_FIELDS.find((name) => start[name]) ?? "text");
  const [text, setText] = useState(start[TEXT_FIELDS.find((name) => start[name]) ?? "text"]?.join("; ") ?? "");
  const [wholeWords, setWholeWords] = useState(start.wholeWords ?? false);
  const [direction, setDirection] = useState(start.direction ?? "");
  const [accountId, setAccountId] = useState(start.accountId ?? "");
  const [currency, setCurrency] = useState(start.currency ?? "");
  const [amountMin, setAmountMin] = useState(start.amountMin?.toString() ?? "");
  const [amountMax, setAmountMax] = useState(start.amountMax?.toString() ?? "");
  const [dateFrom, setDateFrom] = useState(start.dateFrom ?? "");
  const [dateTo, setDateTo] = useState(start.dateTo ?? "");
  const actions = initial?.actions ?? {};
  const [outcome, setOutcome] = useState<Outcome>(initial ? outcomeOf(actions) : "category");
  const [category, setCategory] = useState(actions.category ?? "Other Expense");
  const [target, setTarget] = useState(actions.transferAccountId ?? "");
  const [merchant, setMerchant] = useState(actions.merchant ?? "");
  const [exclude, setExclude] = useState(actions.exclude ?? false);
  const [note, setNote] = useState(actions.note ?? "");
  const [label, setLabel] = useState(actions.label ?? "");
  const [preview, setPreview] = useState<{ key: string; result: RulePreview | null }>({ key: "", result: null });

  const targets = [
    ...data.accounts.map((account) => ({ id: account.id, name: account.name })),
    ...data.ownAccounts.map((account) => ({ id: account.id, name: `${account.name} (${t("rules.accounts.notImported")})` })),
  ];

  const draft = useMemo<RuleDraft | null>(() => {
    const values = split(text);
    const conditions: RuleConditions = {
      ...(values.length ? { [field]: values } : {}),
      // An untouched rule made before keeps matching inside words.
      ...(start.anywhere && !wholeWords ? { anywhere: true } : {}),
      ...(wholeWords && values.length ? { wholeWords: true } : {}),
      ...(direction ? { direction: direction as "in" | "out" } : {}),
      ...(accountId ? { accountId } : {}),
      ...(currency ? { currency } : {}),
      ...(amountMin !== "" ? { amountMin: Number(amountMin) } : {}),
      ...(amountMax !== "" ? { amountMax: Number(amountMax) } : {}),
      ...(dateFrom ? { dateFrom } : {}),
      ...(dateTo ? { dateTo } : {}),
    };
    const next: RuleActions = {
      ...(outcome === "category" && category ? { category } : {}),
      ...(outcome === "transfer" && target ? { transferAccountId: target } : {}),
      ...(outcome === "notTransfer" ? { notTransfer: true } : {}),
      ...(merchant.trim() ? { merchant: merchant.trim() } : {}),
      ...(exclude ? { exclude: true } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(labelName(label) ? { label: labelName(label) } : {}),
    };
    const conditioned = Object.keys(conditions).some((key) => key !== "wholeWords" && key !== "anywhere");
    const digitsOk = !conditions.counterpartyAccount || conditions.counterpartyAccount.every((value) => /\d{4}/.test(value));
    if (!conditioned || !digitsOk || Object.keys(next).length === 0 || (outcome === "transfer" && !target)) return null;
    return { conditions, actions: next };
  }, [field, text, wholeWords, direction, accountId, currency, amountMin, amountMax, dateFrom, dateTo, outcome, category, target, merchant, exclude, note, label, start.anywhere]);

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

  const names: Names = {
    t,
    category: categoryName,
    account: (id) => targets.find((item) => item.id === id)?.name ?? t("rules.accounts.unknown"),
  };
  const current = preview.key === key ? preview.result : null;
  const stateText = (state: RulePreview["sample"][number]["before"]) =>
    [categoryName(state.category), state.excluded ? t("rules.preview.excluded") : "", state.labels].filter(Boolean).join(", ");

  return (
    <form
      data-slot="edit-form"
      className={editForm}
      onSubmit={(event) => {
        event.preventDefault();
        if (draft) onSave(draft);
      }}
    >
      <h3 className="text-[17px] font-bold">{t("rules.editor.if")}</h3>
      <div className={editGrid}>
        <Field label={t("rules.editor.where")}>
          <NativeSelect variant="bare" wrapperClassName="w-full" className={editSelect} value={field} onChange={(event) => setField(event.target.value as TextField)}>
            {TEXT_FIELDS.map((name) => (
              <option key={name} value={name}>
                {t(`rules.field.${name}`)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label={t("rules.editor.contains")} wide>
          <input className={editInput} value={text} maxLength={500} onChange={(event) => setText(event.target.value)} />
        </Field>
      </div>
      <p className={sub}>{t("rules.editor.textHint")}</p>
      <Collapsible
        className="w-full"
        defaultOpen={Boolean(start.direction || start.accountId || start.currency || start.amountMin !== undefined || start.amountMax !== undefined || start.dateFrom || start.dateTo || start.wholeWords)}
      >
        <CollapsibleTrigger className="group/more flex cursor-pointer items-center gap-1.5 py-1 text-left font-semibold">
          <ChevronRightIcon aria-hidden="true" className="size-4 flex-none group-data-[state=open]/more:rotate-90" />
          {t("rules.editor.more")}
        </CollapsibleTrigger>
        <CollapsibleContent className="flex flex-col gap-2 pt-1">
        <label className={toggleRow}>
          <Checkbox checked={wholeWords} onCheckedChange={(state) => setWholeWords(state === true)} />
          {t("rules.editor.wholeWords")}
        </label>
        <div className={editGrid}>
          <Field label={t("rules.editor.direction")}>
            <NativeSelect variant="bare" wrapperClassName="w-full" className={editSelect} value={direction} onChange={(event) => setDirection(event.target.value)}>
              <option value="">{t("rules.editor.any")}</option>
              <option value="out">{t("rules.editor.out")}</option>
              <option value="in">{t("rules.editor.in")}</option>
            </NativeSelect>
          </Field>
          <Field label={t("rules.editor.account")}>
            <NativeSelect variant="bare" wrapperClassName="w-full" className={editSelect} value={accountId} onChange={(event) => setAccountId(event.target.value)}>
              <option value="">{t("rules.editor.any")}</option>
              {data.accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={t("rules.editor.currency")}>
            <NativeSelect variant="bare" wrapperClassName="w-full" className={editSelect} value={currency} onChange={(event) => setCurrency(event.target.value)}>
              <option value="">{t("rules.editor.any")}</option>
              {SUPPORTED_CURRENCIES.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={t("rules.editor.amountMin")}>
            <input className={editInput} type="number" min={0} step="any" value={amountMin} onChange={(event) => setAmountMin(event.target.value)} />
          </Field>
          <Field label={t("rules.editor.amountMax")}>
            <input className={editInput} type="number" min={0} step="any" value={amountMax} onChange={(event) => setAmountMax(event.target.value)} />
          </Field>
          <Field label={t("rules.editor.dateFrom")}>
            <input className={editInput} type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} />
          </Field>
          <Field label={t("rules.editor.dateTo")}>
            <input className={editInput} type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} />
          </Field>
        </div>
        </CollapsibleContent>
      </Collapsible>

      <h3 className="text-[17px] font-bold">{t("rules.editor.then")}</h3>
      <div className={editGrid}>
        <Field label={t("rules.editor.what")} wide>
          <NativeSelect variant="bare" wrapperClassName="w-full" className={editSelect} value={outcome} onChange={(event) => setOutcome(event.target.value as Outcome)}>
            <option value="category">{t("rules.editor.setCategory")}</option>
            <option value="transfer">{t("rules.editor.transfer")}</option>
            <option value="notTransfer">{t("rules.editor.notTransfer")}</option>
            <option value="none">{t("rules.editor.keep")}</option>
          </NativeSelect>
        </Field>
        {outcome === "category" && (
          <Field label={t("th.category")}>
            <NativeSelect variant="bare" wrapperClassName="w-full" className={editSelect} value={category} onChange={(event) => setCategory(event.target.value)}>
              <CategoryOptions current={category} />
            </NativeSelect>
          </Field>
        )}
        {outcome === "transfer" && (
          <Field label={t("rules.editor.target")}>
            <NativeSelect variant="bare" wrapperClassName="w-full" className={editSelect} value={target} onChange={(event) => setTarget(event.target.value)}>
              <option value="">—</option>
              {targets.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
        <Field label={t("rules.editor.merchant")}>
          <input className={editInput} value={merchant} maxLength={80} onChange={(event) => setMerchant(event.target.value)} />
        </Field>
        <Field label={t("rules.editor.label")}>
          <input className={editInput} value={label} maxLength={LABEL_LIMITS.length} onChange={(event) => setLabel(event.target.value)} />
        </Field>
        <Field label={t("rules.editor.note")}>
          <input className={editInput} value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} />
        </Field>
      </div>
      {outcome === "transfer" && <p className={sub}>{t("rules.editor.transferHint")}</p>}
      <label className={toggleRow}>
        <Checkbox checked={exclude} onCheckedChange={(state) => setExclude(state === true)} />
        {t("rules.editor.exclude")}
      </label>

      <div className="min-h-12 w-full border-t border-line-soft pt-2 [overflow-wrap:anywhere] [&>p]:my-1" aria-live="polite">
        {!draft ? (
          <p className={sub}>{t("rules.preview.incomplete")}</p>
        ) : !current ? (
          <p className={sub}>{t("rules.preview.loading")}</p>
        ) : (
          <>
            <p>
              <strong>{`${describeConditions(draft.conditions, names)} → ${describeActions(draft.actions, names)}`}</strong>
            </p>
            <p className={sub}>
              {t("rules.preview.counts", { matched: formatNumber(current.matched), changed: formatNumber(current.changed) })}
              {current.manual > 0 && ` ${t("rules.preview.manual", { count: formatNumber(current.manual) })}`}
            </p>
            {current.conflicts.map((conflict) => {
              const rule: Rule | undefined = data.rules.find((item) => item.id === conflict.ruleId);
              return (
                rule && (
                  <p key={conflict.ruleId} className="text-ui text-bad">
                    {t(conflict.wins === "this" ? "rules.preview.winsThis" : "rules.preview.winsOther", {
                      count: formatNumber(conflict.count),
                      rule: `${describeConditions(rule.conditions, names)} → ${describeActions(rule.actions, names)}`,
                    })}
                  </p>
                )
              );
            })}
            {current.sample.length > 0 && (
              <ul className="mt-2 max-h-[260px] overflow-auto">
                {current.sample.map((row) => (
                  <li key={row.id} className="flex flex-wrap justify-between gap-x-3 gap-y-1 border-b border-line-soft py-1.5">
                    <span className="flex min-w-0 flex-col">
                      <strong>{row.after.merchant}</strong>
                      <span className={sub}>
                        {formatDate(row.date)} · {formatMoney(row.amount, row.currency)} · {row.description}
                      </span>
                    </span>
                    <span className={sub}>
                      {stateText(row.before)} → <strong>{stateText(row.after)}</strong>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      {/* In the dialog, Save and Cancel stay in reach under a long preview. */}
      <div className="flex w-full flex-wrap gap-2 [[data-slot=dialog-content]_&]:sticky [[data-slot=dialog-content]_&]:-bottom-5 [[data-slot=dialog-content]_&]:bg-card [[data-slot=dialog-content]_&]:py-2.5">
        <Button type="submit" variant="default" disabled={busy || !draft}>
          {t("rules.save")}
        </Button>
        <Button onClick={onCancel}>{t("edit.cancel")}</Button>
      </div>
    </form>
  );
}
