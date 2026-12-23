import { dayNumber, toMinor } from "./normalize";
import { parsedStatementSchema, type ParsedAccount, type ParsedStatement, type ParsedTransaction } from "./schema";

export type IssueCode =
  | "schema"
  | "non_finite_amount"
  | "no_transactions"
  | "duplicate_account_ref"
  | "unknown_account_ref"
  | "unknown_currency"
  | "currency_mismatch"
  | "invalid_date"
  | "implausible_date"
  | "day_month_swapped"
  | "ambiguous_dates"
  | "zero_amount"
  | "all_amounts_positive"
  | "sign_error"
  | "balance_mismatch"
  | "totals_mismatch"
  | "skipped_rows"
  | "too_many_rows";

export interface IssueSample {
  /** Index in `transactions`, or -1 when the issue is not about one row. */
  index: number;
  row: unknown;
}

export interface ValidationIssue {
  code: IssueCode;
  severity: "error" | "warning";
  message: string;
  count: number;
  accountRef?: string;
  samples: IssueSample[];
}

export interface ValidationResult {
  ok: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  /** Present when the shape is valid, even if other checks failed. */
  data?: ParsedStatement;
}

export interface ValidateOptions {
  /** Rows in the source file, headers and footers included. */
  fileRowCount: number;
  /** `YYYY-MM-DD`; dates more than a week after it are implausible. Defaults to the current day. */
  today?: string;
}

const SAMPLE_LIMIT = 5;
const SKIPPED_ERROR_SHARE = 0.5;
const SKIPPED_WARNING_SHARE = 0.2;
/** Header and footer lines every file has; skipping this few is never suspicious. */
const SKIPPED_ALLOWANCE = 5;
const ZERO_ERROR_SHARE = 0.2;
const SWAP_NEIGHBOR_GAP_DAYS = 20;
const UNORDERED_SHARE = 0.1;

interface Row {
  index: number;
  row: ParsedTransaction;
  day: number | null;
  minor: number;
}

type Report = (
  severity: ValidationIssue["severity"],
  code: IssueCode,
  message: string,
  rows?: Row[],
  accountRef?: string,
) => void;

const knownCurrencies = new Set(Intl.supportedValuesOf("currency"));

const swappedDay = (date: string): number | null => dayNumber(`${date.slice(0, 4)}-${date.slice(8, 10)}-${date.slice(5, 7)}`);

/** How often a sequence turns against its own dominant direction. */
const orderBreaks = (days: number[]): number => {
  let up = 0;
  let down = 0;
  for (let i = 1; i < days.length; i += 1) {
    if (days[i] > days[i - 1]) up += 1;
    else if (days[i] < days[i - 1]) down += 1;
  }
  return Math.min(up, down);
};

const span = (days: number[]): number =>
  days.reduce((max, day) => Math.max(max, day), -Infinity) - days.reduce((min, day) => Math.min(min, day), Infinity);

const checkDaySwap = (rows: Row[], report: Report, accountRef: string): void => {
  const dated = rows.filter((entry): entry is Row & { day: number } => entry.day !== null);
  if (dated.length < 3) return;

  // Mixed formats: single rows that jump far from both neighbours and fit between them once swapped.
  const outliers = dated.filter((entry, i) => {
    if (i === 0 || i === dated.length - 1) return false;
    const low = Math.min(dated[i - 1].day, dated[i + 1].day);
    const high = Math.max(dated[i - 1].day, dated[i + 1].day);
    if (entry.day >= low - SWAP_NEIGHBOR_GAP_DAYS && entry.day <= high + SWAP_NEIGHBOR_GAP_DAYS) return false;
    const swapped = swappedDay(entry.row.date);
    return swapped !== null && swapped >= low && swapped <= high;
  });
  // Only a file that is otherwise in date order says anything by a row standing out of it.
  const odd = new Set(outliers);
  const rest = dated.filter((entry) => !odd.has(entry)).map((entry) => entry.day);
  if (outliers.length > 0 && orderBreaks(rest) <= Math.max(1, rest.length * UNORDERED_SHARE)) {
    report("error", "day_month_swapped", "Some dates are out of file order and fit once day and month are swapped. Parse one fixed date format.", outliers, accountRef);
    return;
  }

  // Everything swapped: only possible to notice while every day is 12 or less.
  const swapped = dated.map((entry) => swappedDay(entry.row.date));
  if (!swapped.every((day): day is number => day !== null)) return;
  const days = dated.map((entry) => entry.day);
  if (swapped.every((day, i) => day === days[i])) return;
  const breaks = orderBreaks(days);
  const swappedBreaks = orderBreaks(swapped);
  if (breaks >= 2 && swappedBreaks === 0) {
    report("error", "day_month_swapped", "Dates are only in file order with day and month swapped.", dated, accountRef);
  } else if (dated.length >= 5 && swappedBreaks <= breaks && span(swapped) * 5 < span(days)) {
    report("warning", "ambiguous_dates", "Every day is 12 or less and swapping day and month gives a much shorter period. Check the date format in the file.", dated, accountRef);
  }
};

/**
 * Every row moves the balance from `balanceAfter - amount` to `balanceAfter`. In a complete statement these
 * links form one chain, whatever order the rows are listed in, so only its start has no predecessor.
 */
const checkBalanceChain = (rows: Row[], account: ParsedAccount, report: Report): void => {
  const afterOf = (entry: Row): number => toMinor(entry.row.balanceAfter ?? 0);
  const opening = account.openingBalance === undefined ? null : toMinor(account.openingBalance);
  const available = new Map<number, number>();
  for (const balance of [...rows.map(afterOf), ...(opening === null ? [] : [opening])]) {
    available.set(balance, (available.get(balance) ?? 0) + 1);
  }

  let broken: Row[] = [];
  for (const entry of rows) {
    const before = afterOf(entry) - entry.minor;
    const left = available.get(before) ?? 0;
    if (left > 0) available.set(before, left - 1);
    else broken.push(entry);
  }
  // Without a stated opening balance one row, taken to be the earliest, is the start of the chain.
  if (opening === null && broken.length > 0) {
    const start = broken.reduce((best, entry) => ((entry.day ?? Infinity) < (best.day ?? Infinity) ? entry : best));
    broken = broken.filter((entry) => entry !== start);
  }
  if (broken.length === 0) {
    if (opening !== null && !rows.some((entry) => afterOf(entry) - entry.minor === opening)) {
      report("error", "balance_mismatch", "No row continues from openingBalance.", rows.slice(0, 1), account.ref);
    }
    return;
  }

  const afters = new Set(rows.map(afterOf));
  const flipped = broken.filter((entry) => entry.minor !== 0 && afters.has(afterOf(entry) + entry.minor));
  if (flipped.length > 0) {
    report("error", "sign_error", "The running balance only adds up if these amounts have the opposite sign.", flipped, account.ref);
  }
  const rest = broken.filter((entry) => !flipped.includes(entry));
  if (rest.length > 0) {
    report("error", "balance_mismatch", "balanceAfter minus amount matches no other row's balance: an amount is wrong or a row is missing.", rest, account.ref);
  }
};

/** Some banks print the balance only on some rows (end of day): add amounts up between them. */
const checkSparseBalances = (rows: Row[], account: ParsedAccount, report: Report): void => {
  const walk = (ordered: Row[]): Row[] => {
    let running = account.openingBalance === undefined ? null : toMinor(account.openingBalance);
    const broken: Row[] = [];
    for (const entry of ordered) {
      if (running !== null) running += entry.minor;
      if (entry.row.balanceAfter === undefined) continue;
      const stated = toMinor(entry.row.balanceAfter);
      if (running !== null && running !== stated) broken.push(entry);
      running = stated;
    }
    return broken;
  };
  // The file may list either end first: judge it by the direction that fits better.
  const forward = walk(rows);
  const backward = walk([...rows].reverse());
  const broken = backward.length < forward.length ? backward : forward;
  if (broken.length > 0) {
    report("error", "balance_mismatch", "Amounts since the previous stated balance do not add up to this balance.", broken, account.ref);
  }
};

/** Returns true when the account's figures were proven to add up. */
const checkAccount = (account: ParsedAccount, rows: Row[], report: Report): boolean => {
  if (rows.length === 0) return false;
  checkDaySwap(rows, report, account.ref);

  let failed = false;
  let verified = false;
  const reportMoney: Report = (...args) => {
    failed = true;
    report(...args);
  };

  const withBalance = rows.filter((entry) => entry.row.balanceAfter !== undefined).length;
  if (withBalance === rows.length) checkBalanceChain(rows, account, reportMoney);
  else if (withBalance > 0) checkSparseBalances(rows, account, reportMoney);
  if (withBalance > 1) verified = true;

  if (account.openingBalance !== undefined && account.closingBalance !== undefined) {
    const sum = rows.reduce((total, entry) => total + entry.minor, 0);
    const difference = toMinor(account.closingBalance) - toMinor(account.openingBalance);
    if (sum === difference) verified = true;
    else if (sum !== 0 && sum === -difference) {
      reportMoney("error", "sign_error", "opening - sum equals closing: every amount has the wrong sign.", rows, account.ref);
    } else {
      reportMoney("error", "totals_mismatch", `openingBalance + sum of amounts differs from closingBalance by ${(difference - sum) / 1000}.`, rows, account.ref);
    }
  } else if (rows.length >= 10 && withBalance === 0 && rows.every((entry) => entry.minor > 0)) {
    report("warning", "all_amounts_positive", "Every amount is positive and nothing confirms it: check that expenses are negative.", rows, account.ref);
  }

  return verified && !failed;
};

const schemaFailure = (parsed: unknown, issues: { path: PropertyKey[]; message: string }[]): ValidationResult => {
  const transactions = (parsed as { transactions?: unknown[] } | null)?.transactions;
  const grouped = new Map<string, ValidationIssue>();
  for (const issue of issues) {
    const isRow = issue.path[0] === "transactions" && typeof issue.path[1] === "number";
    const index = isRow ? (issue.path[1] as number) : -1;
    const code: IssueCode = isRow && issue.path[2] === "amount" ? "non_finite_amount" : "schema";
    const where = issue.path.map((part) => (typeof part === "number" ? "[]" : String(part))).join(".");
    const key = `${code} ${where} ${issue.message}`;
    const entry = grouped.get(key) ?? { code, severity: "error" as const, message: `${where}: ${issue.message}`, count: 0, samples: [] };
    entry.count += 1;
    if (entry.samples.length < SAMPLE_LIMIT) {
      entry.samples.push({ index, row: index < 0 ? null : transactions?.[index] });
    }
    grouped.set(key, entry);
  }
  return { ok: false, errors: [...grouped.values()], warnings: [] };
};

/** Checks what an AI-written parser returned; issues are meant to be handed back to the model. */
export const validateParsed = (parsed: unknown, options: ValidateOptions): ValidationResult => {
  const shape = parsedStatementSchema.safeParse(parsed);
  if (!shape.success) return schemaFailure(parsed, shape.error.issues);
  const data = shape.data;

  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const report: Report = (severity, code, message, rows = [], accountRef) => {
    (severity === "error" ? errors : warnings).push({
      code,
      severity,
      message,
      count: rows.length || 1,
      ...(accountRef === undefined ? {} : { accountRef }),
      samples: rows.slice(0, SAMPLE_LIMIT).map(({ index, row }) => ({ index, row })),
    });
  };

  const rows: Row[] = data.transactions.map((row, index) => ({ index, row, day: dayNumber(row.date), minor: toMinor(row.amount) }));
  if (rows.length === 0) report("error", "no_transactions", "No transactions were returned.");

  const accounts = new Map<string, ParsedAccount>();
  for (const account of data.accounts) {
    if (accounts.has(account.ref)) report("error", "duplicate_account_ref", `Account ref "${account.ref}" is used twice.`, [], account.ref);
    accounts.set(account.ref, account);
    if (!knownCurrencies.has(account.currency)) {
      report("error", "unknown_currency", `"${account.currency}" is not an ISO 4217 currency code.`, [], account.ref);
    }
  }

  const filtered = (code: IssueCode, message: string, test: (entry: Row) => boolean, severity: "error" | "warning" = "error"): void => {
    const found = rows.filter(test);
    if (found.length > 0) report(severity, code, message, found);
  };
  filtered("unknown_account_ref", "accountRef matches no account.", ({ row }) => !accounts.has(row.accountRef));
  filtered("unknown_currency", "currency is not an ISO 4217 code.", ({ row }) => !knownCurrencies.has(row.currency));
  filtered("currency_mismatch", "Row currency differs from its account: amount must be in the account currency.", ({ row }) => {
    const account = accounts.get(row.accountRef);
    return account !== undefined && account.currency !== row.currency;
  });
  filtered("invalid_date", "date must be a real calendar date written as YYYY-MM-DD.", ({ day }) => day === null);
  const today = dayNumber(options.today ?? new Date().toISOString().slice(0, 10)) ?? Infinity;
  filtered("implausible_date", "date is before 1990 or in the future: check the year and field order.", ({ day }) => day !== null && (day < 7305 || day > today + 7));

  const zeros = rows.filter((entry) => entry.minor === 0);
  if (zeros.length > 0) {
    const severity = zeros.length > rows.length * ZERO_ERROR_SHARE ? "error" : "warning";
    report(severity, "zero_amount", "Amount is zero: check the amount column and number format.", zeros);
  }

  const byAccount = new Map<string, Row[]>();
  for (const entry of rows) {
    const list = byAccount.get(entry.row.accountRef);
    if (list) list.push(entry);
    else byAccount.set(entry.row.accountRef, [entry]);
  }
  let allVerified = byAccount.size > 0;
  for (const [ref, list] of byAccount) {
    const account = accounts.get(ref);
    const verified = account !== undefined && checkAccount(account, list, report);
    allVerified &&= verified;
  }

  const skipped = options.fileRowCount - rows.length;
  if (rows.length > options.fileRowCount) {
    report("error", "too_many_rows", `${rows.length} transactions from ${options.fileRowCount} file rows: rows are repeated.`);
  } else if (rows.length > 0 && skipped > SKIPPED_ALLOWANCE && skipped > options.fileRowCount * SKIPPED_WARNING_SHARE) {
    // Multi-line layouts skip many lines legitimately, which figures that add up prove.
    const severity = !allVerified && skipped > options.fileRowCount * SKIPPED_ERROR_SHARE ? "error" : "warning";
    report(severity, "skipped_rows", `${skipped} of ${options.fileRowCount} file rows produced no transaction.`);
  }

  return { ok: errors.length === 0, errors, warnings, data };
};
