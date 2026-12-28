/**
 * Finds which rules match a row. Pure and fast: rules are indexed by the first letters of one of
 * their texts, so a row only looks at rules that can match it (100,000 rows, 500 rules).
 */
import { normalizeText } from "@/lib/categorize";
import type { RuleConditions } from "./types";

export interface MatchRow {
  merchant: string;
  description: string;
  counterparty: string | null;
  counterpartyAccount: string | null;
  accountId: string;
  accountKind?: string;
  currency: string;
  amount: number;
  /** yyyy-MM-dd */
  date: string;
}

/** Longer keys leave fewer rules to look at for each position. */
const KEY = 3;

type TextField = "merchant" | "description" | "counterparty" | "text";
const TEXT_FIELDS: readonly TextField[] = ["merchant", "counterparty", "description", "text"];

const ASCII = /^[\x20-\x7e]*$/;
/** {@link normalizeText}, with a shortcut for the plain text most banks write. */
export const fold = (value: string | null | undefined): string => {
  if (!value) return "";
  return ASCII.test(value) ? value.replace(/ {2,}/g, " ").trim().toUpperCase() : normalizeText(value);
};

const WORD = /[\p{L}\p{N}]/u;
const isWord = (char: string | undefined): boolean => char !== undefined && WORD.test(char);

/** Whether `needle` occurs where a word starts (and, with `whole`, where a word ends). */
export const contains = (haystack: string, needle: string, whole: boolean, anywhere: boolean): boolean => {
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + 1)) {
    if (!anywhere && at > 0 && isWord(haystack[at - 1])) continue;
    if (whole && isWord(haystack[at + needle.length])) continue;
    return true;
  }
  return false;
};

interface Compiled {
  conditions: RuleConditions;
  texts: Partial<Record<TextField, string[]>>;
  digits: string[] | null;
  except: Compiled[];
}

const compile = (conditions: RuleConditions): Compiled => {
  const texts: Compiled["texts"] = {};
  for (const field of TEXT_FIELDS) {
    const list = conditions[field];
    // A text that folds to nothing (only spaces or accents) would match every row; it matches none.
    if (list) texts[field] = list.map(fold).filter(Boolean);
  }
  return {
    conditions,
    texts,
    digits: conditions.counterpartyAccount?.map((value) => value.replace(/\D/g, "")) ?? null,
    except: conditions.except?.map(compile) ?? [],
  };
};

export interface Matcher {
  /** Indexes (into the list given) of the rules that match, in ascending order. */
  match(row: MatchRow): number[];
}

/** A row's folded texts, worked out once and only when a rule asks. */
const textsOf = (row: MatchRow, folded: (value: string | null) => string) => {
  const cache: Partial<Record<TextField, string>> = {};
  return (field: TextField): string =>
    (cache[field] ??=
      field === "text" ? fold(`${row.merchant} ${row.description} ${row.counterparty ?? ""}`) : folded(row[field]));
};

export const createMatcher = (rules: readonly RuleConditions[]): Matcher => {
  const compiled = rules.map(compile);
  // field -> first few characters of the needle -> [needle, rule]; `lengths` are the key lengths used.
  const index: Partial<Record<TextField, Map<string, [string, number][]>>> = {};
  const unindexed: number[] = [];
  const lengths = new Set<number>();
  compiled.forEach((rule, position) => {
    const field = TEXT_FIELDS.find((name) => rule.texts[name]);
    if (!field) {
      unindexed.push(position);
      return;
    }
    const map = (index[field] ??= new Map());
    for (const needle of rule.texts[field]!) {
      const key = needle.slice(0, KEY);
      lengths.add(key.length);
      const bucket = map.get(key);
      if (bucket) bucket.push([needle, position]);
      else map.set(key, [[needle, position]]);
    }
  });
  const indexed = TEXT_FIELDS.filter((field) => index[field]);
  const seen = new Int32Array(compiled.length);
  let stamp = 0;

  // Merchants and counterparties repeat a lot.
  const memo = new Map<string, string>();
  const folded = (value: string | null): string => {
    if (!value) return "";
    let result = memo.get(value);
    if (result === undefined) {
      result = fold(value);
      if (memo.size < 50_000) memo.set(value, result);
    }
    return result;
  };

  const passes = (rule: Compiled, row: MatchRow, text: (field: TextField) => string): boolean => {
    const c = rule.conditions;
    if (c.direction && (c.direction === "in" ? row.amount <= 0 : row.amount >= 0)) return false;
    if (c.accountId && row.accountId !== c.accountId) return false;
    if (c.currency && row.currency !== c.currency) return false;
    if (c.accountKind && row.accountKind !== c.accountKind) return false;
    if (c.dayOfMonth && !c.dayOfMonth.includes(Number(row.date.slice(8, 10)))) return false;
    if (c.amountMin !== undefined && Math.abs(row.amount) < c.amountMin) return false;
    if (c.amountMax !== undefined && Math.abs(row.amount) > c.amountMax) return false;
    if (c.dateFrom && row.date < c.dateFrom) return false;
    if (c.dateTo && row.date > c.dateTo) return false;
    for (const field of TEXT_FIELDS) {
      const needles = rule.texts[field];
      if (needles && !needles.some((needle) => contains(text(field), needle, c.wholeWords === true, c.anywhere === true))) return false;
    }
    if (rule.digits) {
      const number = row.counterpartyAccount?.replace(/\D/g, "") ?? "";
      if (!number || !rule.digits.some((wanted) => number.endsWith(wanted))) return false;
    }
    return !rule.except.some((exception) => passes(exception, row, text));
  };

  return {
    match(row) {
      const text = textsOf(row, folded);
      const candidates = [...unindexed];
      stamp += 1;
      for (const field of indexed) {
        const haystack = text(field);
        const map = index[field]!;
        for (let at = 0; at < haystack.length; at += 1) {
          for (const length of lengths) {
            const bucket = map.get(haystack.substr(at, length));
            if (!bucket) continue;
            for (const [needle, position] of bucket) {
              if (seen[position] === stamp || !haystack.startsWith(needle, at)) continue;
              seen[position] = stamp;
              candidates.push(position);
            }
          }
        }
      }
      candidates.sort((a, b) => a - b);
      return candidates.filter((position) => passes(compiled[position], row, text));
    },
  };
};
