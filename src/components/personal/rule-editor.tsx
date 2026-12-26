"use client";

/** A rule as a form, with what it would change shown before it is saved. */
import { LABEL_LIMITS, labelName } from "@/lib/labels";
import { useEffect, useMemo, useState } from "react";
import { send } from "@/components/manual/client";
import { CategoryOptions, Field } from "@/components/manual/fields";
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
      className="edit-form rule-editor"
      onSubmit={(event) => {
        event.preventDefault();
        if (draft) onSave(draft);
      }}
    >
      <h3>{t("rules.editor.if")}</h3>
      <div className="edit-grid">
        <Field label={t("rules.editor.where")}>
          <select value={field} onChange={(event) => setField(event.target.value as TextField)}>
            {TEXT_FIELDS.map((name) => (
              <option key={name} value={name}>
                {t(`rules.field.${name}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("rules.editor.contains")} wide>
          <input value={text} maxLength={500} onChange={(event) => setText(event.target.value)} />
        </Field>
      </div>
      <p className="sub">{t("rules.editor.textHint")}</p>
      <details open={Boolean(start.direction || start.accountId || start.currency || start.amountMin !== undefined || start.amountMax !== undefined || start.dateFrom || start.dateTo || start.wholeWords)}>
        <summary>{t("rules.editor.more")}</summary>
        <label className="toggle-row">
          <input type="checkbox" checked={wholeWords} onChange={(event) => setWholeWords(event.target.checked)} />
          {t("rules.editor.wholeWords")}
        </label>
        <div className="edit-grid">
          <Field label={t("rules.editor.direction")}>
            <select value={direction} onChange={(event) => setDirection(event.target.value)}>
              <option value="">{t("rules.editor.any")}</option>
              <option value="out">{t("rules.editor.out")}</option>
              <option value="in">{t("rules.editor.in")}</option>
            </select>
          </Field>
          <Field label={t("rules.editor.account")}>
            <select value={accountId} onChange={(event) => setAccountId(event.target.value)}>
              <option value="">{t("rules.editor.any")}</option>
              {data.accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("rules.editor.currency")}>
            <select value={currency} onChange={(event) => setCurrency(event.target.value)}>
              <option value="">{t("rules.editor.any")}</option>
              {SUPPORTED_CURRENCIES.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          </Field>
          <Field label={t("rules.editor.amountMin")}>
            <input type="number" min={0} step="any" value={amountMin} onChange={(event) => setAmountMin(event.target.value)} />
          </Field>
          <Field label={t("rules.editor.amountMax")}>
            <input type="number" min={0} step="any" value={amountMax} onChange={(event) => setAmountMax(event.target.value)} />
          </Field>
          <Field label={t("rules.editor.dateFrom")}>
            <input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} />
          </Field>
          <Field label={t("rules.editor.dateTo")}>
            <input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} />
          </Field>
        </div>
      </details>

      <h3>{t("rules.editor.then")}</h3>
      <div className="edit-grid">
        <Field label={t("rules.editor.what")} wide>
          <select value={outcome} onChange={(event) => setOutcome(event.target.value as Outcome)}>
            <option value="category">{t("rules.editor.setCategory")}</option>
            <option value="transfer">{t("rules.editor.transfer")}</option>
            <option value="notTransfer">{t("rules.editor.notTransfer")}</option>
            <option value="none">{t("rules.editor.keep")}</option>
          </select>
        </Field>
        {outcome === "category" && (
          <Field label={t("th.category")}>
            <select value={category} onChange={(event) => setCategory(event.target.value)}>
              <CategoryOptions current={category} />
            </select>
          </Field>
        )}
        {outcome === "transfer" && (
          <Field label={t("rules.editor.target")}>
            <select value={target} onChange={(event) => setTarget(event.target.value)}>
              <option value="">—</option>
              {targets.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label={t("rules.editor.merchant")}>
          <input value={merchant} maxLength={80} onChange={(event) => setMerchant(event.target.value)} />
        </Field>
        <Field label={t("rules.editor.label")}>
          <input value={label} maxLength={LABEL_LIMITS.length} onChange={(event) => setLabel(event.target.value)} />
        </Field>
        <Field label={t("rules.editor.note")}>
          <input value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} />
        </Field>
      </div>
      {outcome === "transfer" && <p className="sub">{t("rules.editor.transferHint")}</p>}
      <label className="toggle-row">
        <input type="checkbox" checked={exclude} onChange={(event) => setExclude(event.target.checked)} />
        {t("rules.editor.exclude")}
      </label>

      <div className="rule-preview" aria-live="polite">
        {!draft ? (
          <p className="sub">{t("rules.preview.incomplete")}</p>
        ) : !current ? (
          <p className="sub">{t("rules.preview.loading")}</p>
        ) : (
          <>
            <p>
              <strong>{`${describeConditions(draft.conditions, names)} → ${describeActions(draft.actions, names)}`}</strong>
            </p>
            <p className="sub">
              {t("rules.preview.counts", { matched: formatNumber(current.matched), changed: formatNumber(current.changed) })}
              {current.manual > 0 && ` ${t("rules.preview.manual", { count: formatNumber(current.manual) })}`}
            </p>
            {current.conflicts.map((conflict) => {
              const rule: Rule | undefined = data.rules.find((item) => item.id === conflict.ruleId);
              return (
                rule && (
                  <p key={conflict.ruleId} className="sub rule-conflict">
                    {t(conflict.wins === "this" ? "rules.preview.winsThis" : "rules.preview.winsOther", {
                      count: formatNumber(conflict.count),
                      rule: `${describeConditions(rule.conditions, names)} → ${describeActions(rule.actions, names)}`,
                    })}
                  </p>
                )
              );
            })}
            {current.sample.length > 0 && (
              <ul className="rule-sample">
                {current.sample.map((row) => (
                  <li key={row.id}>
                    <span className="edit-name">
                      <strong>{row.after.merchant}</strong>
                      <span className="sub">
                        {formatDate(row.date)} · {formatMoney(row.amount, row.currency)} · {row.description}
                      </span>
                    </span>
                    <span className="sub">
                      {stateText(row.before)} → <strong>{stateText(row.after)}</strong>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      <div className="chips">
        <button type="submit" className="btn primary" disabled={busy || !draft}>
          {t("rules.save")}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          {t("edit.cancel")}
        </button>
      </div>
    </form>
  );
}
