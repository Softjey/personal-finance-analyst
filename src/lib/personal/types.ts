/** Shapes of the personal model, safe to import in the browser. */

export interface CategoryInfo {
  id: string;
  /** The person's own name for it; null keeps the built-in (translated) name. */
  name: string | null;
  color: string;
  /** Id of its group. A category that stands alone is its own group. */
  group: string;
  hidden: boolean;
  /** Rows of this category show under this one instead (set when a category is hidden or removed). */
  replacedBy: string | null;
  builtIn: boolean;
  /** Removed custom category: not listed anywhere, its stored rows follow `replacedBy`. */
  removed: boolean;
}

export interface GroupInfo {
  id: string;
  name: string | null;
  color: string;
  builtIn: boolean;
}

export interface CatalogData {
  categories: CategoryInfo[];
  groups: GroupInfo[];
}

/** All given conditions must match. A list matches when any of its items does. */
export interface RuleConditions {
  /** Merchant, description and counterparty read as one text. */
  text?: string[];
  merchant?: string[];
  description?: string[];
  counterparty?: string[];
  /** Digits of the other side's account number, or of its end. */
  counterpartyAccount?: string[];
  accountId?: string;
  currency?: string;
  direction?: "in" | "out";
  /** Whose account the row is on. */
  accountKind?: "Personal" | "Business";
  /** Days of the month, 1–31. */
  dayOfMonth?: number[];
  /** Of the absolute amount, in the account currency. */
  amountMin?: number;
  amountMax?: number;
  dateFrom?: string;
  dateTo?: string;
  /** Text must match whole words, so "BP" does not match "BPID". */
  wholeWords?: boolean;
  /** Text may start in the middle of a word (how rules made before the personal model behaved). */
  anywhere?: boolean;
  /** Any one of these holding stops the rule. */
  except?: RuleException[];
}

export type RuleException = Omit<RuleConditions, "except">;

/** One part of a split payment: how much of it, and where it goes. */
export interface SplitPart {
  /** Exactly one of `percent`, `amount` (in the account currency) and `rest`. */
  percent?: number;
  amount?: number;
  rest?: boolean;
  /** Exactly one of these two. */
  category?: string;
  debtAccountId?: string;
}

export interface RuleActions {
  category?: string;
  /** A cleaner name to show instead of the bank's. */
  merchant?: string;
  /** The row is a transfer to or from this account; a cash, investment, debt or deposit one follows it. */
  transferAccountId?: string;
  /** Not money moving between own accounts, whatever the import said. */
  notTransfer?: boolean;
  /** The payment counts as several: parts that add up to the whole. */
  split?: SplitPart[];
  /** Stays in balances, left out of income, spending and charts. */
  exclude?: boolean;
  note?: string;
}

export interface Rule {
  id: string;
  enabled: boolean;
  conditions: RuleConditions;
  actions: RuleActions;
  /** "user", "agent", "demo" or "migrated". */
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

/** An account of the person that is not imported: only used to recognise transfers to it. */
export interface OwnAccount {
  id: string;
  name: string;
  /** Last digits (or the whole number) of the account. */
  digits: string;
  createdAt: number;
}

export interface MemoryNote {
  id: string;
  text: string;
  /** "user" or "agent". */
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

/** A row that shows how two rules meet. */
export interface RuleExample {
  id: string;
  date: string;
  amount: number;
  currency: string;
  merchant: string;
}

export interface RuleOverlap {
  ruleId: string;
  count: number;
  example: RuleExample;
}

export interface RuleStats {
  ruleId: string;
  /** Rows the conditions match. */
  matched: number;
  /** Of them, rows where the rule takes effect. */
  applied: number;
  /** Matched rows that keep what was set by hand. */
  manual: number;
  /** Rows this rule takes from rules below it, and rows rules above it take from it. */
  beats: RuleOverlap[];
  beatenBy: RuleOverlap[];
}
