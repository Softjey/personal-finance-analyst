/** A rule as one plain sentence. */
import type { Rule, RuleConditions } from "@/lib/personal/types";
import { formatDate, formatNumber } from "@/lib/format";
import type { TranslateParams } from "@/lib/i18n";

export interface Names {
  t: (key: string, params?: TranslateParams) => string;
  category: (id: string) => string;
  account: (id: string) => string;
}

const quoted = (values: readonly string[], t: Names["t"]): string => values.map((value) => t("rules.quote", { value })).join(` ${t("rules.or")} `);

export const describeConditions = (conditions: RuleConditions, { t, account }: Names): string => {
  const parts: string[] = [];
  const text = (key: string, values: string[] | undefined) => values && parts.push(t(`rules.if.${key}`, { value: quoted(values, t) }));
  text("text", conditions.text);
  text("merchant", conditions.merchant);
  text("description", conditions.description);
  text("counterparty", conditions.counterparty);
  text("counterpartyAccount", conditions.counterpartyAccount);
  if (conditions.direction) parts.push(t(`rules.if.${conditions.direction}`));
  if (conditions.accountId) parts.push(t("rules.if.account", { value: account(conditions.accountId) }));
  if (conditions.currency) parts.push(t("rules.if.currency", { value: conditions.currency }));
  if (conditions.amountMin !== undefined) parts.push(t("rules.if.amountMin", { value: formatNumber(conditions.amountMin) }));
  if (conditions.amountMax !== undefined) parts.push(t("rules.if.amountMax", { value: formatNumber(conditions.amountMax) }));
  if (conditions.dateFrom) parts.push(t("rules.if.dateFrom", { value: formatDate(conditions.dateFrom) }));
  if (conditions.dateTo) parts.push(t("rules.if.dateTo", { value: formatDate(conditions.dateTo) }));
  return parts.join(` ${t("rules.and")} `);
};

export const describeActions = (actions: Rule["actions"], { t, category, account }: Names): string => {
  const parts: string[] = [];
  if (actions.category) parts.push(t("rules.then.category", { value: category(actions.category) }));
  if (actions.transferAccountId) parts.push(t("rules.then.transfer", { value: account(actions.transferAccountId) }));
  if (actions.notTransfer) parts.push(t("rules.then.notTransfer"));
  if (actions.merchant) parts.push(t("rules.then.merchant", { value: actions.merchant }));
  if (actions.exclude) parts.push(t("rules.then.exclude"));
  if (actions.note) parts.push(t("rules.then.note", { value: actions.note }));
  if (actions.label) parts.push(t("rules.then.label", { value: actions.label }));
  return parts.join(", ");
};
