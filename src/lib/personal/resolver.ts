/**
 * The one place that decides what a row is: its category, whether it is a transfer between own
 * accounts, the merchant name shown, and whether it is left out of analytics. Order of authority:
 * a manual edit of the row, then the rules (first match wins), then what the import stored.
 * The dataset, import drafts, exports and agent tools all go through here.
 */
import { categorize } from "@/lib/categorize";
import { openUserDb } from "@/lib/db";
import type { TransactionCategory } from "@/types/bank";
import type { Catalog } from "./catalog";
import { createMatcher, type MatchRow } from "./match";
import { listOwnAccounts, listRules, loadCatalog } from "./store";
import { splitAmounts } from "./split";
import type { OwnAccount, Rule, RuleActions, RuleConditions, SplitPart } from "./types";

export interface ResolveRow extends MatchRow {
  /** The category stored by the import (or the built-in guess of a manual row). */
  category: string;
  manualCategory: string | null;
  isInternal: boolean;
  /** The person said this row is not a transfer between own accounts. */
  notTransfer: boolean;
  /** The person renamed the merchant of this row. */
  merchantEdited: boolean;
  /** The row is linked to another one or marked as money paid back: it stays whole. */
  noSplit?: boolean;
}

export interface ResolvedPart {
  /** Signed like the row. */
  amount: number;
  category: TransactionCategory;
  isInternal: boolean;
  /** The person whose debt takes this part. */
  debtAccountId?: string;
}

export interface Resolved {
  category: TransactionCategory;
  isInternal: boolean;
  merchant: string;
  excluded: boolean;
  note?: string;
  /** The account a rule says the money went to or came from. */
  transferAccountId?: string;
  /** The parts a rule splits the row into: category parts first, they add up to the row. */
  split?: ResolvedPart[];
  /** What decided the category. */
  source: "manual" | "rule" | "import";
  /** The rule that decided it, when `source` is "rule". */
  ruleId?: string;
}

/** A rule the matcher reads: the person's own rules, then those implied by not-imported accounts. */
export interface ActiveRule {
  id: string;
  conditions: RuleConditions;
  actions: RuleActions;
}

const MIN_DIGITS_IN_TEXT = 6;

/** Transfers to accounts that are not imported: recognised by their number, or else their name. */
export const ownAccountRules = (accounts: readonly OwnAccount[]): ActiveRule[] =>
  accounts.flatMap((account): ActiveRule[] => {
    const actions = { transferAccountId: account.id };
    const id = `own:${account.id}`;
    if (!account.digits) return [{ id, conditions: { counterparty: [account.name], wholeWords: true }, actions }];
    const byNumber: ActiveRule = { id, conditions: { counterpartyAccount: [account.digits] }, actions };
    // Some banks write the other account only into the description. Short numbers would match dates.
    return account.digits.length < MIN_DIGITS_IN_TEXT
      ? [byNumber]
      : [byNumber, { id, conditions: { description: [account.digits], anywhere: true }, actions }];
  });

export interface Resolver {
  catalog: Catalog;
  /** Active rules, strongest first. */
  rules: readonly ActiveRule[];
  debts?: ReadonlySet<string>;
  resolve(row: ResolveRow): Resolved;
  /** Positions in `rules` of those matching the row. */
  matching(row: MatchRow): number[];
}

/** The parts of a row under a split, or null when the split cannot apply to it. */
const splitRow = (row: ResolveRow, parts: readonly SplitPart[], debts: ReadonlySet<string> | undefined): ResolvedPart[] | null => {
  if (row.noSplit || row.manualCategory) return null;
  // The debt account was removed or became something else: its part would vanish from spending.
  if (debts && parts.some((part) => part.debtAccountId && !debts.has(part.debtAccountId))) return null;
  // Not to a debt for a row the person called no transfer, nor from the debt account to itself.
  if (parts.some((part) => part.debtAccountId && (row.notTransfer || part.debtAccountId === row.accountId))) return null;
  const amounts = splitAmounts(row.amount, parts);
  if (!amounts) return null;
  return parts
    .map(
      (part, at): ResolvedPart =>
        part.debtAccountId
          ? { amount: amounts[at], category: "Internal Transfer", isInternal: true, debtAccountId: part.debtAccountId }
          : { amount: amounts[at], category: part.category!, isInternal: false }
    )
    .sort((a, b) => Number(a.isInternal) - Number(b.isInternal));
};

/** `debts`: the ids of the debt accounts that exist; without it every part's account is taken to. */
export const createResolver = (catalog: Catalog, rules: readonly ActiveRule[], debts?: ReadonlySet<string>): Resolver => {
  const matcher = createMatcher(rules.map((rule) => rule.conditions));
  return {
    catalog,
    rules,
    debts,
    matching: (row) => matcher.match(row),
    resolve(row) {
      let merchant: string | undefined;
      let note: string | undefined;
      let excluded = false;
      let classified: ActiveRule | undefined;
      let split: ResolvedPart[] | undefined;
      for (const position of matcher.match(row)) {
        const rule = rules[position];
        const { actions } = rule;
        merchant ??= actions.merchant;
        note ??= actions.note;
        excluded ||= actions.exclude === true;
        if (classified) continue;
        if (actions.split) {
          const parts = splitRow(row, actions.split, debts);
          if (parts) {
            classified = rule;
            split = parts;
          }
        } else if (actions.transferAccountId) {
          // Not for a row the person called otherwise, nor from an account to itself.
          if (!row.notTransfer && actions.transferAccountId !== row.accountId) classified = rule;
        } else if (actions.category || actions.notTransfer) {
          classified = rule;
        }
      }

      let category = row.category;
      let isInternal = row.isInternal;
      let source: Resolved["source"] = "import";
      let transferAccountId: string | undefined;
      if (row.manualCategory) {
        category = row.manualCategory;
        isInternal = category === "Internal Transfer";
        source = "manual";
      } else if (classified) {
        source = "rule";
        const { actions } = classified;
        if (split) {
          category = split[0].category;
          isInternal = split[0].isInternal;
        } else if (actions.transferAccountId) {
          category = "Internal Transfer";
          isInternal = true;
          transferAccountId = actions.transferAccountId;
        } else if (actions.category) {
          category = actions.category;
          isInternal = category === "Internal Transfer";
        } else {
          isInternal = false;
          if (category === "Internal Transfer") {
            category = categorize({ description: row.description, merchant: row.merchant, amount: row.amount });
          }
        }
      }
      return {
        category: catalog.resolve(category, row.amount),
        isInternal,
        merchant: row.merchantEdited || merchant === undefined ? row.merchant : merchant,
        excluded,
        ...(note !== undefined ? { note } : {}),
        ...(transferAccountId ? { transferAccountId } : {}),
        ...(split && source === "rule" ? { split: split.map((part) => ({ ...part, category: catalog.resolve(part.category, part.amount) })) } : {}),
        source,
        ...(source === "rule" ? { ruleId: classified!.id } : {}),
      };
    },
  };
};

export interface ResolverOptions {
  /** Rows of an import replace the demo, so its rules must not shape them. */
  withoutDemo?: boolean;
  /** Stronger than the stored rules (rules of an import draft). */
  extra?: readonly ActiveRule[];
}

export const loadResolver = (userId: string, { withoutDemo = false, extra = [] }: ResolverOptions = {}): Resolver => {
  const rules: ActiveRule[] = listRules(userId, { withoutDemo }).filter((rule: Rule) => rule.enabled);
  const own = withoutDemo
    ? listOwnAccounts(userId).filter(
        (account) => !openUserDb(userId).prepare("SELECT 1 FROM own_accounts WHERE id = ? AND is_demo = 1").get(account.id)
      )
    : listOwnAccounts(userId);
  const debts = openUserDb(userId).prepare("SELECT id FROM accounts WHERE type = 'debt'").all() as unknown as { id: string }[];
  return createResolver(loadCatalog(userId), [...extra, ...rules, ...ownAccountRules(own)], new Set(debts.map((account) => account.id)));
};

/** The columns of a stored transaction the resolver reads. */
export interface StoredRowColumns {
  account_id: string;
  date: string;
  description: string;
  merchant: string;
  counterparty: string | null;
  counterparty_account: string | null;
  amount: number;
  category: string;
  manual_category: string | null;
  is_internal: number;
  not_transfer: number;
  merchant_edited: number;
  transfer_of?: string | null;
  refund_of?: string | null;
  money_back_category?: string | null;
}

export const fromStored = (row: StoredRowColumns, account: { currency: string; kind: string } | undefined): ResolveRow => ({
  accountId: row.account_id,
  accountKind: account?.kind,
  currency: account?.currency ?? "",
  noSplit: Boolean(row.transfer_of || row.refund_of || row.money_back_category),
  date: row.date,
  description: row.description,
  merchant: row.merchant,
  counterparty: row.counterparty,
  counterpartyAccount: row.counterparty_account,
  amount: row.amount,
  category: row.category,
  manualCategory: row.manual_category,
  isInternal: row.is_internal === 1,
  notTransfer: row.not_transfer === 1,
  merchantEdited: row.merchant_edited === 1,
});
