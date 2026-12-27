/** The «Accounts and debts» page: which block each account is in, and what the blocks add up to. */
import type { CapitalToggles } from "@/lib/analytics/dashboard";
import type { AccountSummary } from "@/types/bank";

/** "accounts" stands in for "personal" and "business" while there is no business account to tell apart. */
export type BlockKey = "accounts" | "personal" | "business" | "investment" | "debt" | "deposit";

export interface AccountItem {
  account: AccountSummary;
  /** The current balance in the base currency. */
  balanceBase: number;
}

export interface AccountBlock<T extends AccountItem> {
  key: BlockKey;
  items: T[];
  total: number;
  /** False when a money switch leaves the block out of the total above the page. */
  counted: boolean;
}

export interface AccountOverview<T extends AccountItem> {
  /** «You have now»: the counted blocks together. */
  total: number;
  blocks: AccountBlock<T>[];
  /** Only then does the form ask "personal or business". */
  hasBusiness: boolean;
}

/** An account statements feed is missing data after this many days without an import. */
export const STALE_DAYS = 25;

const DAY_MS = 86_400_000;

/** A figure a person keeps by hand does not go out of date by itself; a closed account has nothing to miss. */
export const isStale = (account: AccountSummary, now: number): boolean =>
  account.fromStatements === true &&
  account.updatedAt !== undefined &&
  Math.abs(account.currentBalance) >= 0.005 &&
  now - account.updatedAt > STALE_DAYS * DAY_MS;

const ORDER: BlockKey[] = ["accounts", "personal", "business", "investment", "debt", "deposit"];

const isMoney = ({ account }: AccountItem): boolean => account.type === "bank" || account.type === "cash";

/** Cents are added as whole numbers, so that nothing like -0.0000001 is shown. */
const sum = (values: number[]): number => values.reduce((total, value) => total + Math.round(value * 100), 0) / 100;

/** Owed to the person first, then what they owe, settled last; the larger first. */
const debtRank = ({ balanceBase }: AccountItem): number => (Math.abs(balanceBase) < 0.005 ? 2 : balanceBase > 0 ? 0 : 1);

/**
 * Whether personal and business are told apart, on the page and in the form. The one place that
 * decides it: a setting of the person can be passed to `accountOverview` instead.
 */
const anyBusiness = (items: readonly AccountItem[]): boolean => items.some((item) => isMoney(item) && item.account.kind === "Business");

export const accountOverview = <T extends AccountItem>(
  items: readonly T[],
  toggles: CapitalToggles,
  hasBusiness: boolean = anyBusiness(items)
): AccountOverview<T> => {
  const keyOf = (item: T): BlockKey => {
    const { type, kind } = item.account;
    if (type !== "bank" && type !== "cash") return type;
    if (!hasBusiness) return "accounts";
    return kind === "Business" ? "business" : "personal";
  };
  const counted: Partial<Record<BlockKey, boolean>> = {
    investment: toggles.investments,
    debt: toggles.debts,
    deposit: toggles.deposits,
  };

  const blocks = ORDER.flatMap((key) => {
    const own = items.filter((item) => keyOf(item) === key);
    if (!own.length) return [];
    // Bank accounts before cash, otherwise as they were added.
    if (key === "debt") own.sort((a, b) => debtRank(a) - debtRank(b) || Math.abs(b.balanceBase) - Math.abs(a.balanceBase));
    else own.sort((a, b) => Number(a.account.type === "cash") - Number(b.account.type === "cash"));
    return [{ key, items: own, total: sum(own.map((item) => item.balanceBase)), counted: counted[key] ?? true }];
  });

  return { blocks, total: sum(blocks.filter((block) => block.counted).map((block) => block.total)), hasBusiness };
};
