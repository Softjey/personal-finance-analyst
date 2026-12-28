/** A rule as plain words: its short name, its conditions and its actions. */
import type { Actions, AutoRule, Conditions, SplitPart } from "@/components/automation/contract";
import { subjectOf } from "@/components/automation/model";
import { formatDate, formatNumber } from "@/lib/format";
import type { TranslateParams } from "@/lib/i18n";

export interface Names {
  t: (key: string, params?: TranslateParams) => string;
  category: (id: string) => string;
  account: (id: string) => string;
}

const quoted = (values: readonly string[], t: Names["t"]): string => values.map((value) => t("rules.quote", { value })).join(` ${t("rules.or")} `);

export const describeConditions = (conditions: Conditions, names: Names): string => {
  const { t, account } = names;
  const parts: string[] = [];
  const text = (key: string, values: string[] | undefined) => values && parts.push(t(`rules.if.${key}`, { value: quoted(values, t) }));
  text("text", conditions.text);
  text("merchant", conditions.merchant);
  text("description", conditions.description);
  text("counterparty", conditions.counterparty);
  text("counterpartyAccount", conditions.counterpartyAccount);
  if (conditions.direction) parts.push(t(`rules.if.${conditions.direction}`));
  if (conditions.accountId) parts.push(t("rules.if.account", { value: account(conditions.accountId) }));
  if (conditions.accountKind) parts.push(t(`rules.if.kind.${conditions.accountKind}`));
  if (conditions.currency) parts.push(t("rules.if.currency", { value: conditions.currency }));
  if (conditions.amountMin !== undefined) parts.push(t("rules.if.amountMin", { value: formatNumber(conditions.amountMin) }));
  if (conditions.amountMax !== undefined) parts.push(t("rules.if.amountMax", { value: formatNumber(conditions.amountMax) }));
  if (conditions.dateFrom) parts.push(t("rules.if.dateFrom", { value: formatDate(conditions.dateFrom) }));
  if (conditions.dateTo) parts.push(t("rules.if.dateTo", { value: formatDate(conditions.dateTo) }));
  if (conditions.dayOfMonth) parts.push(t("rules.if.dayOfMonth", { value: conditions.dayOfMonth.join(", ") }));
  const all = parts.join(` ${t("rules.and")} `);
  if (!conditions.except?.length) return all;
  const except = conditions.except.map((item) => describeConditions(item, names)).join(` ${t("rules.or")} `);
  return `${all}, ${t("rules.except", { value: except })}`;
};

export const describeSplit = (parts: readonly SplitPart[], { t, category, account }: Names): string =>
  parts
    .map((part) => {
      const to = part.debtAccountId ? t("rules.split.debt", { value: account(part.debtAccountId) }) : category(part.category ?? "");
      const much = part.rest ? t("rules.split.rest") : part.percent !== undefined ? `${part.percent}%` : formatNumber(part.amount ?? 0);
      return `${much} ${to}`;
    })
    .join(", ");

export const describeActions = (actions: Actions, names: Names): string => {
  const { t, category, account } = names;
  const parts: string[] = [];
  if (actions.category) parts.push(t("rules.then.category", { value: category(actions.category) }));
  if (actions.split) parts.push(t("rules.then.split", { value: describeSplit(actions.split, names) }));
  if (actions.transferAccountId) parts.push(t("rules.then.transfer", { value: account(actions.transferAccountId) }));
  if (actions.notTransfer) parts.push(t("rules.then.notTransfer"));
  if (actions.merchant) parts.push(t("rules.then.merchant", { value: actions.merchant }));
  if (actions.exclude) parts.push(t("rules.then.exclude"));
  if (actions.note) parts.push(t("rules.then.note", { value: actions.note }));
  return parts.join(", ");
};

/** The one line a rule is listed by, such as «Сільпо понад 2 000 → Дім і побут». */
export const ruleTitle = (rule: Pick<AutoRule, "conditions" | "actions">, names: Names): string => {
  const { t, category, account } = names;
  const { conditions, actions } = rule;
  const text = subjectOf(conditions);
  let subject = text;
  if (subject) {
    if (conditions.amountMin !== undefined) subject = t("auto.title.over", { subject, amount: formatNumber(conditions.amountMin) });
    if (conditions.amountMax !== undefined) subject = t("auto.title.under", { subject, amount: formatNumber(conditions.amountMax) });
  } else subject = describeConditions(conditions, names);
  subject = subject.charAt(0).toLocaleUpperCase() + subject.slice(1);

  if (actions.category) return `${subject} → ${category(actions.category)}`;
  if (actions.split) return `${subject} → ${t("auto.title.split")}`;
  if (actions.transferAccountId) {
    const value = account(actions.transferAccountId);
    return text ? `${subject} → ${t("auto.title.transferTo", { account: value })}` : t("auto.title.transfer", { account: value });
  }
  if (actions.notTransfer) return t("auto.title.notTransfer", { subject });
  if (actions.merchant) return t("auto.title.rename", { subject: text ?? subject, name: actions.merchant });
  if (actions.exclude) return t("auto.title.exclude", { subject });
  return t("auto.title.note", { subject, note: actions.note ?? "" });
};
