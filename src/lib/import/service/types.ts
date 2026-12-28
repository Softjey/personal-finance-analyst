import type { ParsedStatement } from "@/lib/import/postprocess";
import type { PictureWarning } from "@/lib/import/vision/read";
import type { Doubts, ReadingAnswer } from "./reading";
import type { AccountKind, AccountType, TransactionCategory } from "@/types/bank";

export const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** A file name or label may hold a whole account or card number: only its last 4 digits stay. */
export const shortNumbers = (text: string): string =>
  text.replace(/\d(?:[ -]?\d){7,}/g, (run) => `…${run.replace(/\D/g, "").slice(-4)}`);

export const SERVICE_LIMITS = {
  /** Uploads one user can have waiting. */
  uploads: 30,
  uploadChars: 60_000_000,
  /** Uploads together with what their parsers returned. */
  storedChars: 120_000_000,
  /** All open drafts of one user together. */
  draftChars: 100_000_000,
  filesPerRequest: 10,
  requestBytes: 30 * 1024 * 1024,
  openDrafts: 10,
  draftRows: 50_000,
  accountsPerDraft: 50,
  /** Transactions per call of the structured (agent) input. */
  batchRows: 200,
  merchantsPerCall: 150,
  pageRows: 500,
};

export type ImportErrorCode =
  | "not_found"
  | "needs_parser"
  | "busy"
  | "invalid"
  | "too_large"
  | "too_many_drafts"
  | "not_a_draft"
  | "unresolved"
  | "changed"
  | "forbidden";

export class ImportError extends Error {
  constructor(
    readonly code: ImportErrorCode,
    /** Safe to show: ids and counts only, never file contents. */
    readonly details?: Record<string, unknown>
  ) {
    super(code);
    this.name = "ImportError";
  }
}

export interface DraftSource {
  id: string;
  /** Rows of one file are never duplicates of each other; agent batches of one statement share it. */
  fileId: string;
  name: string;
  uploadId?: string;
  fingerprint?: string;
  code?: string;
  statement: ParsedStatement;
  /** Validation warnings about this file, for the review screen. */
  warnings?: PictureWarning[];
  /** What the file does not say and whoever read it had to guess. */
  doubts?: Doubts;
}

/** A guess about how a file reads, for the person to confirm or correct. */
export interface ReadingQuestion {
  /** For a `reading` edit. */
  id: string;
  kind: "currency" | "date_order" | "signs";
  files: string[];
  suggested: string;
  /** For dates: the order they were read in, before any answer. */
  read?: string;
  /** Why the file does not settle it. */
  reason: "no_currency_named" | "both_fit" | "other_fits" | "no_signs";
  /** For a currency: what the file does name. */
  found?: string[];
  /** A row of the file, as it was read. */
  example?: { date: string; amount: number; currency: string };
  /** Given now, or remembered for this layout. */
  answer?: string;
}

export type AccountTarget = "new" | { accountId: string } | { draftAccountId: string };

export interface RowEdit {
  include?: boolean;
  /** `include` was decided without the person, for a possible repeat of this row. */
  decidedOf?: string;
  category?: TransactionCategory;
  internal?: boolean;
  pairWith?: string;
  amount?: number;
  date?: string;
  description?: string;
}

export interface AccountEdit {
  name?: string;
  type?: AccountType;
  kind?: AccountKind;
  target?: AccountTarget;
}

/** What a draft stores: the parsed files and the user's changes. Everything else is computed. */
export interface DraftData {
  sources: DraftSource[];
  rows: Record<string, RowEdit>;
  accounts: Record<string, AccountEdit>;
  /** Merchant id -> category, from the user or the AI. */
  merchants: Record<string, TransactionCategory>;
  rules: { pattern: string; category: TransactionCategory }[];
  /** Answers about how a layout reads, by its fingerprint (or file). */
  readings?: Record<string, ReadingAnswer>;
  /** Answer for all possible duplicates that have no own answer. */
  includePossible?: boolean;
  /** Payees (merchant ids) the person already said something about, or passed over: not asked again. */
  asked?: string[];
  /** Category of each row when the import was first shown, to say what has changed since. */
  baseline?: Record<string, TransactionCategory>;
  /** The rows the person has filtered in the import card, so "these" in the chat means them. */
  selection?: { ids: string[]; filter: string };
}

export interface DraftAccount {
  id: string;
  name: string;
  number: string;
  currency: string;
  kind: AccountKind;
  type: AccountType;
  status: "matched" | "new" | "question";
  /** Stored account the rows go to, when matched. */
  accountId?: string;
  /** Stored accounts it may be, when it is a question. */
  candidates: { accountId: string; name: string; number: string }[];
  question?: string;
  /** The answer the question proposes; the rows are compared with it until the user decides. */
  suggested?: { accountId: string } | { draftAccountId: string };
  /** Rows this account shares with the suggested one. */
  overlap?: number;
  /** The user chose "a new one" over what recognition proposed, and may take that back. */
  separated?: boolean;
  openingBalance?: number;
  closingBalance?: number;
  rows: number;
}

export interface DraftRow {
  id: string;
  account: string;
  date: string;
  amount: number;
  currency: string;
  description: string;
  counterparty?: string;
  merchant: string;
  merchantId: string;
  category: TransactionCategory;
  /** null: a possible duplicate the user has not decided about. */
  include: boolean | null;
  duplicate?: "exact" | "possible";
  internal: boolean;
  /** The other side of a transfer: a draft row or a stored transaction. */
  pairId?: string;
  /** Possible other sides; nothing is linked until the user says so. */
  transferCandidates?: string[];
  refundOf?: string;
}

/** A payee nothing knows, to be sorted with one answer. */
export interface DraftPayee {
  /** Merchant id, for a `merchant` edit. */
  key: string;
  name: string;
  count: number;
  /** Signed total in `currency`. */
  sum: number;
  currency: string;
  category: string;
  /** A person who gets or sends money regularly: worth asking what it is for. */
  person?: boolean;
  suggested?: string;
}

export interface DraftSummary {
  id: string;
  /** Changes whenever anything confirming would write does; confirming sends back the one seen. */
  revision: string;
  files: string[];
  accounts: DraftAccount[];
  counts: {
    rows: number;
    included: number;
    duplicates: number;
    possible: number;
    internal: number;
    refunds: number;
    uncategorized: number;
    transferQuestions: number;
  };
  /** `in` and `out` include own transfers; `transfersIn` and `transfersOut` are that part of them. */
  totals: {
    account: string;
    currency: string;
    month: string;
    in: number;
    out: number;
    transfersIn: number;
    transfersOut: number;
    count: number;
  }[];
  /** Account ids and row ids that block confirming. */
  questions: { accounts: string[]; duplicates: number; transfers: number; reading: number };
  /** Every guess about how the files read, answered ones too. */
  reading: ReadingQuestion[];
  /** Payees without a category, biggest sums first. */
  payees: DraftPayee[];
  warnings: string[];
  fileWarnings: ({ file: string } & PictureWarning)[];
  canConfirm: boolean;
}
