/**
 * What a statement itself does not say, so that whoever read it had to guess: the currency, whether
 * 03.04 is in March or April, and whether amounts with no sign are spending or income. The guess is
 * noticed here, asked about, and the person's answer is applied to the parsed rows.
 */
import type { ExtractedFile } from "@/lib/import/extract";
import { findHeader } from "@/lib/import/extract/table";
import type { ParsedStatement } from "@/lib/import/postprocess";

export type DateOrder = "dmy" | "mdy";
export type Signs = "spending" | "income" | "as_read";

export interface Doubts {
  /** The file names none of these; `found` are the currencies it does name. `before`: said of this layout earlier. */
  currency?: { read: string; found: string[]; before?: string }[];
  dates?: { read: DateOrder; suggested: DateOrder; reason: "both_fit" | "other_fits" };
  signs?: { suggested: Signs };
}

export interface ReadingAnswer {
  currency?: string;
  dateOrder?: DateOrder;
  signs?: Signs;
  /** With `signs: "spending"`: payees whose rows are money received all the same. */
  incomePayees?: string[];
}

/** An answer kept with a layout's parser, for one account of it. */
export interface Remembered extends ReadingAnswer {
  /** What the file named when the currency was said. */
  named?: string[];
  /** The import that saved it: undoing that import forgets it. */
  importId?: string;
}

/** Which accounts a file is of, as far as it says: two exports of one layout can be of different ones. */
export const accountsOf = (statement: ParsedStatement): string =>
  [...new Set(statement.accounts.map((account) => (account.number ?? "").replace(/\D/g, "").slice(-4)).filter(Boolean))].sort().join();

// --- Currency ---

const CODES =
  "PLN|EUR|USD|UAH|GBP|CHF|CZK|SEK|NOK|DKK|HUF|RON|BGN|TRY|JPY|CNY|CAD|AUD|NZD|HKD|SGD|INR|BRL|MXN|ZAR|ILS|AED|GEL|KZT|MDL|BYN|RUB|ISK|THB";

/** How a statement names a currency besides its code. A match only has to show that the file speaks of it. */
const NAMES: [string, RegExp][] = [
  ["PLN", /zł|złot|zlot/i],
  ["EUR", /€|\beuro/i],
  ["USD", /\$|dollar|долар|доллар/i],
  ["GBP", /£|pound|sterling/i],
  ["UAH", /₴|грн|гривн|hryvn/i],
  ["CHF", /\bFr\.|franken|franc/i],
  ["CZK", /Kč|korun/i],
  ["HUF", /\bFt\b|forint/i],
  ["SEK", /\bkr\b|kronor/i],
  ["NOK", /\bkr\b|kroner/i],
  ["DKK", /\bkr\b|kroner/i],
  ["RON", /\blei\b/i],
  ["TRY", /₺|\bTL\b/],
  ["JPY", /¥/],
  ["CNY", /¥/],
  ["INR", /₹/],
];

const COUNTRY: Record<string, string> = {
  PL: "PLN", UA: "UAH", GB: "GBP", CH: "CHF", CZ: "CZK", HU: "HUF", SE: "SEK", NO: "NOK", DK: "DKK", RO: "RON",
  DE: "EUR", FR: "EUR", ES: "EUR", IT: "EUR", NL: "EUR", BE: "EUR", AT: "EUR", IE: "EUR", PT: "EUR", FI: "EUR", SK: "EUR",
  LT: "EUR", LV: "EUR", EE: "EUR", GR: "EUR", SI: "EUR", LU: "EUR",
};

export const namedCurrencies = (content: string): Set<string> => {
  const found = new Set<string>(content.match(new RegExp(`(?<![A-Za-z])(?:${CODES})(?![A-Za-z])`, "g")) ?? []);
  for (const [code, pattern] of NAMES) if (pattern.test(content)) found.add(code);
  for (const [, country] of content.matchAll(/(?<![A-Z0-9])([A-Z]{2})\d{2}(?: ?[A-Z0-9]{4}){3}/g)) {
    if (COUNTRY[country]) found.add(COUNTRY[country]);
  }
  return found;
};

/** What a layout says without naming it: British sort codes, and dates written month first, as in the US. */
export const impliedCurrencies = (content: string): string[] => {
  const dates = pairsIn(content);
  const monthFirst = dates.some((pair) => pair.second > 12) && dates.every((pair) => pair.first <= 12);
  const british = /sort ?code|(?<![\d-])\d{2}-\d{2}-\d{2} \d{8}(?!\d)/i.test(content);
  return [...(british ? ["GBP"] : []), ...(monthFirst || /routing (?:number|no)/i.test(content) ? ["USD"] : [])];
};

// --- Dates ---

interface Pair {
  first: number;
  second: number;
  year: number;
}

const NUMERIC_DATE = /(?<![\d./-])(\d{1,2})([./-])(\d{1,2})\2(\d{4}|\d{2})(?![\d])/g;

const pairsIn = (text: string): Pair[] =>
  [...text.matchAll(NUMERIC_DATE)].map(([, first, , second, year]) => ({
    first: Number(first),
    second: Number(second),
    year: year.length === 2 ? 2000 + Number(year) : Number(year),
  }));

/** The date of each row: its first short cell that starts with a numeric date. */
const rowDates = (rows: readonly string[][]): Pair[] =>
  rows.flatMap((row) => {
    for (const cell of row) {
      const text = cell.trim();
      if (text.length <= 30 && /^\d{1,2}[./-]\d{1,2}[./-]\d{2}/.test(text)) return pairsIn(text).slice(0, 1);
    }
    return [];
  });

const iso = ({ first, second, year }: Pair, order: DateOrder): string => {
  const [day, month] = order === "dmy" ? [first, second] : [second, first];
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};

const fits = (pairs: readonly Pair[], order: DateOrder): boolean =>
  pairs.every((pair) => {
    const [day, month] = order === "dmy" ? [pair.first, pair.second] : [pair.second, pair.first];
    return month >= 1 && month <= 12 && day >= 1 && day <= 31;
  });

const span = (dates: readonly string[]): number => {
  const days = dates.map((date) => Date.parse(date) / 86_400_000);
  return days.reduce((a, b) => Math.max(a, b), -Infinity) - days.reduce((a, b) => Math.min(a, b), Infinity);
};

const inOrder = (dates: readonly string[]): boolean =>
  dates.every((date, i) => i === 0 || dates[i - 1] <= date) || dates.every((date, i) => i === 0 || dates[i - 1] >= date);

/**
 * The order the dates can only be in, or null when both readings are believable: by days past 12,
 * by dates in the future, by which reading runs in order, and by which covers a statement's period.
 */
export const decideOrder = (dates: readonly Pair[], everywhere: readonly Pair[], today: number): DateOrder | null | "same" => {
  if (dates.every((pair) => pair.first === pair.second)) return "same";
  const orders: DateOrder[] = ["dmy", "mdy"];
  // A period in a header proves the order as well as a row does.
  const proven = orders.filter((order) => fits(everywhere, order));
  const possible = orders.filter((order) => fits(dates, order));
  if (possible.length < 2) return possible[0] ?? "same";
  if (proven.length === 1) return proven[0];
  const read = possible.map((order) => ({ order, dates: dates.map((pair) => iso(pair, order)) }));
  const only = (test: (dates: string[]) => boolean): DateOrder | undefined => {
    const passed = read.filter((item) => test(item.dates));
    return passed.length === 1 ? passed[0].order : undefined;
  };
  const tomorrow = new Date(today + 86_400_000).toISOString().slice(0, 10);
  const past = only((list) => list.every((date) => date <= tomorrow));
  if (past) return past;
  if (new Set(read[0].dates).size >= 5) {
    const ordered = only(inOrder);
    if (ordered) return ordered;
  }
  const spans = read.map((item) => span(item.dates));
  const short = Math.min(...spans);
  if (short <= 62 && Math.max(...spans) > Math.max(90, short * 3)) return read[spans.indexOf(short)].order;
  return null;
};

/** Which order whoever read the file used, seen in the dates it returned. */
const orderRead = (dates: readonly Pair[], statement: ParsedStatement): DateOrder | undefined => {
  const returned = new Set(statement.transactions.map((row) => row.date));
  const hits = (order: DateOrder) => dates.filter((pair) => returned.has(iso(pair, order))).length;
  const [dmy, mdy] = [hits("dmy"), hits("mdy")];
  return dmy === mdy ? undefined : dmy > mdy ? "dmy" : "mdy";
};

const datesDoubt = (
  content: string,
  rows: readonly string[][],
  statement: ParsedStatement,
  today: number,
  before: DateOrder | undefined
): Doubts["dates"] => {
  const dates = rowDates(rows);
  // A few dates in a header are not the date column, which may well be written unambiguously.
  if (dates.length === 0 || dates.length * 2 < statement.transactions.length) return undefined;
  const read = orderRead(dates, statement);
  if (!read) return undefined;
  const everywhere = pairsIn(content);
  const decided = decideOrder(dates, everywhere, today);
  // What the person said outweighs a likely reading, though not dates that fit only one order.
  const open = decided !== "same" && fits(everywhere, "dmy") && fits(everywhere, "mdy");
  if (before && open && before !== read) return { read, suggested: before, reason: "both_fit" };
  if (decided === null) return { read, suggested: before ?? read, reason: "both_fit" };
  if (decided === "same" || decided === read) return undefined;
  return { read, suggested: decided, reason: "other_fits" };
};

// --- Signs ---

/** Fewer rows, or one payee only (interest on savings), can well all go one way. */
const SIGN_ROWS = 5;
const SIGN_PAYEES = 3;

const DIRECTION_HEADER =
  /debit|credit|withdraw|deposit|paid (?:in|out)|money (?:in|out)|\bdr\b|\bcr\b|direction|wydat|wpływ|obciąż|uznani|дебет|кредит|дебит|списан|зарахуван|витрат|надходж|расход|приход|příjm|výdaj|soll|haben|eingang|ausgang|cargo|abono|débit|crédit|entrada|salida/i;
const DIRECTION_CELL = /^(?:d|c|dr|cr|db|debit|credit|wn|ma|in|out|s|h)$/i;
const NEGATIVE = /^(?:[€£$₴]\s?)?(?:[-−]\s?(?:[€£$₴]|zł)?\s?\d[\d  .,']*|\d[\d  .,']*\s?[-−]|\(\s?\d[\d  .,']*\))(?:\s?(?:[A-Z]{3}|zł|грн\.?|[€£$₴]))?$/;

const oneWay = (statement: ParsedStatement): boolean => {
  const payees = new Set(statement.transactions.map((row) => row.counterparty || row.description));
  return statement.transactions.length >= SIGN_ROWS && payees.size >= SIGN_PAYEES;
};

/** Whether the file itself says which way money went. */
const showsDirection = (rows: readonly string[][], statement: ParsedStatement): boolean => {
  if (statement.accounts.some((account) => account.openingBalance !== undefined && account.closingBalance !== undefined)) return true;
  if (statement.transactions.some((row) => row.balanceAfter !== undefined)) return true;
  const header = rows[findHeader(rows as string[][])] ?? [];
  if (header.some((cell) => DIRECTION_HEADER.test(cell))) return true;
  return rows.some((row) =>
    row.some((cell) => {
      const text = cell.trim();
      return text.length <= 24 && (DIRECTION_CELL.test(text) || (NEGATIVE.test(text) && !/^\d{1,4}[./-]\d/.test(text)));
    })
  );
};

// --- Both ways of importing ---

/**
 * The doubts about one reading of a statement. With no file (rows typed in by an agent) only the rows
 * can be looked at: their dates, and amounts that are all positive.
 */
export const findDoubts = (statement: ParsedStatement, file?: ExtractedFile, today = Date.now(), before?: Remembered): Doubts => {
  const doubts: Doubts = {};
  if (!file) {
    if (oneWay(statement) && statement.transactions.every((row) => row.amount > 0)) doubts.signs = { suggested: "spending" };
    return doubts;
  }
  const content = `${file.name}\n${file.text}\n${file.rows.map((row) => row.join(" ")).join("\n")}`;
  const found = new Set([...namedCurrencies(content), ...impliedCurrencies(content)]);
  const unnamed = [...new Set(statement.accounts.map((account) => account.currency))].filter((currency) => !found.has(currency));
  // An earlier answer still holds where this file happens to mention the currency the parser guessed.
  const reads = [...new Set(statement.accounts.map((account) => account.currency))];
  if (before?.currency && reads.length === 1 && reads[0] !== before.currency && !unnamed.includes(reads[0])) unnamed.push(reads[0]);
  if (unnamed.length > 0) {
    doubts.currency = unnamed.map((read) => ({ read, found: [...found].slice(0, 5), ...(before?.currency ? { before: before.currency } : {}) }));
  }
  const dates = datesDoubt(content, file.rows, statement, today, before?.dateOrder);
  if (dates) doubts.dates = dates;
  // Once a layout is known to show no direction, a short file of it needs the answer as much as a long one.
  if ((oneWay(statement) || before?.signs) && statement.transactions.length > 0 && !showsDirection(file.rows, statement)) {
    const mixed = statement.transactions.some((row) => row.amount > 0) && statement.transactions.some((row) => row.amount < 0);
    doubts.signs = { suggested: before?.signs ?? (mixed ? "as_read" : "spending") };
  }
  return doubts;
};

/** The part of an earlier answer that this file does not contradict: the rest is asked about again. */
export const stillHolds = (doubts: Doubts, before: Remembered, sameAccount: boolean): ReadingAnswer | undefined => {
  const answer: ReadingAnswer = {};
  const named = new Set([...(before.named ?? []), before.currency]);
  // A currency belongs to an account, not to a layout.
  if (sameAccount && doubts.currency?.every((item) => item.found.every((code) => named.has(code)))) answer.currency = before.currency;
  const { dates } = doubts;
  if (dates && !(dates.reason === "other_fits" && dates.suggested !== before.dateOrder)) answer.dateOrder = before.dateOrder;
  if (doubts.signs) {
    answer.signs = before.signs;
    answer.incomePayees = before.incomePayees;
  }
  return answer.currency || answer.dateOrder || answer.signs ? answer : undefined;
};

/** A day past 12 has no other reading. */
const swapDate = (date: string): string =>
  Number(date.slice(8, 10)) > 12 ? date : `${date.slice(0, 4)}-${date.slice(8, 10)}-${date.slice(5, 7)}`;

export const payeeOf = (row: { counterparty?: string; description: string }): string =>
  (row.counterparty || row.description).trim().toLowerCase();

/** The statement as the person's answers say it should be read. Rows keep their places. */
export const applyAnswer = (statement: ParsedStatement, doubts: Doubts | undefined, answer: ReadingAnswer | undefined): ParsedStatement => {
  if (!doubts || !answer) return statement;
  const currencyFor = (read: string) =>
    answer.currency && doubts.currency?.some((item) => item.read === read) ? answer.currency : read;
  const swap = Boolean(doubts.dates && answer.dateOrder && answer.dateOrder !== doubts.dates.read);
  const signs = doubts.signs ? answer.signs : undefined;
  const income = new Set(answer.incomePayees);
  const currencies = new Map(statement.accounts.map((account) => [account.ref, account.currency]));
  return {
    accounts: statement.accounts.map((account) => ({ ...account, currency: currencyFor(account.currency) })),
    transactions: statement.transactions.map((row) => ({
      ...row,
      date: swap ? swapDate(row.date) : row.date,
      currency: currencyFor(currencies.get(row.accountRef) ?? row.currency),
      amount:
        !signs || signs === "as_read"
          ? row.amount
          : Math.abs(row.amount) * (signs === "income" || income.has(payeeOf(row)) ? 1 : -1),
    })),
  };
};
