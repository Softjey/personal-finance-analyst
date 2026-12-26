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

/** All given conditions must match. A text list matches when any of its texts does. */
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
  /** Of the absolute amount, in the account currency. */
  amountMin?: number;
  amountMax?: number;
  dateFrom?: string;
  dateTo?: string;
  /** Text must match whole words, so "BP" does not match "BPID". */
  wholeWords?: boolean;
  /** Text may start in the middle of a word (how rules made before the personal model behaved). */
  anywhere?: boolean;
}

export interface RuleActions {
  category?: string;
  /** A cleaner name to show instead of the bank's. */
  merchant?: string;
  /** The row is a transfer to or from this account; a cash, investment, debt or deposit one follows it. */
  transferAccountId?: string;
  /** Not money moving between own accounts, whatever the import said. */
  notTransfer?: boolean;
  /** Stays in balances, left out of income, spending and charts. */
  exclude?: boolean;
  note?: string;
  /** A label to put on the row; every matching rule adds its own. */
  label?: string;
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
