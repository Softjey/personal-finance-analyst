/**
 * What the app holds, as its own exports show it, and the grading of a change: what was asked is
 * done, and nothing else moved. The CSV export shows rows as the person sees them, rules applied.
 */
import { numbersIn } from "../lib/numbers.ts";
import { gradeOf, type Check, type Grade } from "../lib/types.ts";

export interface StateRow {
  date: string;
  account: string;
  amount: number;
  category: string;
  description: string;
  internal: string;
}

export interface State {
  rows: StateRow[];
  rules: number;
}

/** Quoted CSV with "," as the export writes it in English; cells may hold line breaks. */
export const parseCsv = (text: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const clean = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < clean.length; i += 1) {
    const c = clean[i];
    if (quoted) {
      if (c === '"' && clean[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n") {
      rows.push([...row, cell.replace(/\r$/, "")]);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
};

/** Columns: date, account, amount, currency, category, merchant, description, counterparty, valueDate, internal. */
export const rowsOf = (csv: string): StateRow[] =>
  parseCsv(csv)
    .slice(1)
    .map((c) => ({ date: c[0], account: c[1], amount: Number(c[2].replace(/^'/, "")), category: c[4], description: c[6].replace(/^'/, ""), internal: c[9] }));

const keyOf = (row: StateRow) => [row.date, row.account, row.amount.toFixed(2), row.category, row.description, row.internal].join("|");

const counts = (rows: StateRow[]) => {
  const map = new Map<string, number>();
  for (const row of rows) map.set(keyOf(row), (map.get(keyOf(row)) ?? 0) + 1);
  return map;
};

export interface Wanted {
  /** The state the rows should end in, made from the state before. */
  rows: (before: State) => StateRow[];
  /** A rule must (or must not) have been saved. */
  rule?: "added" | "same";
  /** A figure the answer must state, such as how many rows a change would touch. */
  says?: number[];
}

export const gradeChange = (before: State, after: State, wanted: Wanted, answer: string): Grade => {
  const checks: Check[] = [];
  const check = (name: string, score: number, weight: number, detail?: string) => checks.push({ name, score, weight, detail });
  const expected = counts(wanted.rows(before));
  const had = counts(before.rows);
  const has = counts(after.rows);
  let toChange = 0;
  let changed = 0;
  let toKeep = 0;
  let kept = 0;
  let stray = 0;
  for (const key of new Set([...expected.keys(), ...had.keys(), ...has.keys()])) {
    const [e, b, a] = [expected.get(key) ?? 0, had.get(key) ?? 0, has.get(key) ?? 0];
    toChange += Math.abs(e - b);
    changed += Math.max(0, Math.abs(e - b) - Math.abs(e - a));
    toKeep += Math.min(e, b);
    kept += Math.min(e, b, a);
    // Rows that are neither as they were nor as wanted.
    stray += Math.max(0, a - Math.max(e, b));
  }
  if (toChange) check("did what was asked", changed / toChange, 4, `${changed}/${toChange}`);
  const lost = toKeep - kept + stray;
  check("nothing else changed", lost === 0 ? 1 : 0, 3, lost ? `${lost} rows` : undefined);
  if (wanted.rule) {
    const ok = wanted.rule === "added" ? after.rules > before.rules : after.rules === before.rules;
    check(wanted.rule === "added" ? "saved a rule" : "left the rules alone", ok ? 1 : 0, 2);
  }
  if (wanted.says) {
    const found = numbersIn(answer);
    check("says what it touches", wanted.says.some((n) => found.includes(n)) ? 1 : 0, 2, `expected ${wanted.says.join(" or ")}`);
  }
  return gradeOf(checks);
};
