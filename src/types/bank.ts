import type { RateHistory } from "@/lib/fx";
import type { CatalogData } from "@/lib/personal/types";

/** The categories every account starts with. */
export type BuiltInCategory =
  | "Income"
  | "Internal Transfer"
  | "Partner"
  | "Family"
  | "Friends"
  | "Housing"
  | "Groceries"
  | "Dining"
  | "Vending"
  | "Transport"
  | "Investments"
  | "Subscriptions & Apps"
  | "Education"
  | "Bank Fees"
  | "Taxes & Gov"
  | "Shopping"
  | "Travel"
  | "Entertainment"
  | "Utilities"
  | "Healthcare"
  | "Donations"
  | "Insurance"
  | "Personal Care"
  | "Business Services"
  | "Online Payments"
  | "Clothing & Shoes"
  | "Electronics"
  | "Home & Household"
  | "Coffee & Bakery"
  | "Fast Food"
  | "Food Delivery"
  | "Sports & Fitness"
  | "Phone & Internet"
  | "Cloud & Dev"
  | "AI Tools"
  | "Social Security"
  | "Income Tax & VAT"
  | "Accounting"
  | "Cash & ATM"
  | "Other Expense"
  | "Other Income";

/** A category id: a built-in one or one the person added (see `lib/personal`). Never a closed list. */
export type TransactionCategory = BuiltInCategory | (string & {});

/** Coarser buckets above {@link TransactionCategory}; some categories (e.g. Housing) are their own group. */
export type CategoryGroup =
  | "Housing"
  | "Bills & Utilities"
  | "Food & Drink"
  | "Shopping"
  | "Transport & Travel"
  | "Software & Online"
  | "Taxes & Admin"
  | "Education"
  | "Health & Wellness"
  | "Leisure"
  | "Transfers to People"
  | "Investments"
  | "Banking"
  | "Other";

export type AccountKind = "Business" | "Personal" | "Unknown";

/** Where the money sits. Everything except "bank" has its own capital toggle or group. */
export type AccountType = "bank" | "cash" | "investment" | "debt" | "deposit";

/** A debt paid in instalments: how many payments are left and the size of each, in the account currency. */
export interface Installment {
  payments: number;
  amount: number;
}

export interface AccountSummary {
  id: string;
  /** Masked account number for display (e.g. "**** 1234"), or "" when there is none. */
  accountNumber: string;
  accountAlias: string;
  currency: string;
  kind: AccountKind;
  type: AccountType;
  startBalance: number;
  currentBalance: number;
  /** Date (yyyy-MM-dd) the data of this account reaches: last statement or last transaction. */
  exportDate: string | null;
  periodStart: string | null;
  transactionCount: number;
  /** Investment portfolio: only counted in capital when the dashboard toggle is on. */
  isInvestment?: boolean;
  /** What one person owes me (negative: I owe them): counted when the "include debts" toggle is on. */
  isDebt?: boolean;
  /**
   * A security deposit a landlord holds. Blocked money that may never come back in full, so it is
   * only counted in capital when the "include deposits" toggle is on.
   */
  isDeposit?: boolean;
  isDemo?: boolean;
  /** Nobody stated a balance, so it is counted from zero. */
  balanceUnknown?: boolean;
  /**
   * When the figure was last brought up to date, in epoch milliseconds: the last statement import, or,
   * for an account no statement fed, the last change by a person or an assistant.
   */
  updatedAt?: number;
  /** Statements feed the account, so an old `updatedAt` means missing data. */
  fromStatements?: boolean;
  /** Only on a debt with payments still to make. */
  installment?: Installment;
}

export interface BankTransaction {
  id: string;
  accountId: string;
  accountAlias: string;
  accountKind: AccountKind;
  accountNumber: string;
  currency: string;
  bookingDate: string;
  valueDate: string;
  bookingDateISO: string;
  monthKey: string;
  description: string;
  merchant: string;
  counterparty: string | null;
  counterpartyAccount: string | null;
  amount: number;
  balanceAfter: number;
  /** `amount` in the pivot currency (EUR). */
  amountPivot: number;
  /** `balanceAfter` in the pivot currency, for combining balances across currencies. */
  balanceAfterPivot: number;
  category: TransactionCategory;
  isInternalTransfer: boolean;
  order: number;
  /** Set on a refund row to the id of the purchase it reverses. */
  refundOf?: string;
  /** Money paid back that lowers this category, without one particular purchase. */
  refundCategory?: TransactionCategory;
  /** The part of the row that is money paid back (0 to 1), when not all of it is. The rest is income. */
  refundShare?: number;
  /** Group of the category, as this person arranged it. */
  categoryGroup?: string;
  /** A rule keeps the row in balances but out of income, spending and charts. */
  excluded?: boolean;
  /** Note a rule puts on the row. */
  note?: string;
  /** Neither the person nor a rule said what this is: it waits under "To sort". */
  unsorted?: boolean;
  /** One part of a payment a rule splits: `of` is the stored row, `total` the whole payment. */
  split?: { of: string; index: number; count: number; total: number };
  /** Set on a row shown in another currency: its own one and the rate of its date that was applied. */
  restated?: { currency: string; rate: number };
  /** Computed other side of a transfer into a virtual account: the id of the row (or split part) it mirrors. */
  mirrorOf?: string;
}

export interface BankDataset {
  accounts: AccountSummary[];
  transactions: BankTransaction[];
  /** EUR per one unit of each supported currency, today. */
  ratesToPivot: Record<string, number>;
  /** The same for past days; convert through `createFx` (`lib/fx`). */
  rateHistory?: RateHistory;
  /** The currency the user wants totals in. */
  displayCurrency: string;
  /** The saved switches of which money counts (lib/settings/capital.ts); absent: the defaults. */
  capital?: { investments: boolean; debts: boolean; deposits: boolean };
  /** The person's «У мене є бізнес» (lib/settings/business.ts). */
  hasBusiness: boolean;
  /** True while any demo account exists. */
  isDemo: boolean;
  /** Categories and groups as this person has them. */
  catalog?: CatalogData;
}
