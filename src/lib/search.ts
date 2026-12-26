/**
 * What people type into the transaction search. Spaces narrow ("orlen 2026"), commas widen
 * ("orlen, shell"), numbers are amounts ("459", "459,00", ">1000", "100-200"), and words are found
 * whatever their diacritics, spacing or alphabet ("zabka", "mcdonalds", "орлен"). Browser safe.
 */
import { normalizeText } from "@/lib/categorize";
import { merchantName } from "@/lib/merchant";

export interface Searchable {
  id: string;
  merchant: string;
  description: string;
  counterparty?: string | null;
  category: string;
  accountAlias: string;
  amount: number;
  note?: string;
  labels?: string[];
}

const fold = (text: string): string => normalizeText(text).replace(/Ґ/g, "Г");

/** Without the spaces and marks people leave out: "McDonald's" is "mcdonalds", "Media Markt" "mediamarkt". */
const squeeze = (text: string): string => text.replace(/[\s'’ʼ`.\-&_]+/g, "");

const CYRILLIC = "АБВГДЕЄЖЗИІКЛМНОПРСТУФХЦЧШЩЬЪЫЭЮЯ";
const LATIN = [
  // As Ukrainians transliterate, and as Poles write the same sounds.
  "A B V H D E IE ZH Z Y I K L M N O P R S T U F KH TS CH SH SHCH _ _ Y E IU IA".split(" "),
  "A B W G D E IE Z Z I I K L M N O P R S T U F H C CZ SZ SZCZ _ _ Y E IU IA".split(" "),
];

const transliterate = (word: string, table: string[]): string =>
  Array.from(word, (char) => {
    const at = CYRILLIC.indexOf(char);
    return at < 0 ? char : table[at].replace("_", "");
  }).join("");

const UA_KEYS = "йцукенгшщзхїфівапролджєячсмитьбюыэ";
const EN_KEYS = "qwertyuiop[]asdfghjkl;'zxcvbnm,.s'";

/** A Latin word typed with the Ukrainian keyboard left on: "дшвд" is "lidl". */
const fromWrongLayout = (word: string): string | null => {
  const keys = Array.from(word.toLowerCase(), (char) => EN_KEYS[UA_KEYS.indexOf(char)]);
  return keys.every((key) => key !== undefined) ? keys.join("").toUpperCase() : null;
};

/** The spellings a typed word is looked for in. */
const spellings = (word: string): string[] => {
  const folded = fold(word);
  if (!/\p{Script=Cyrillic}/u.test(folded)) return [folded];
  const latin = LATIN.map((table) => transliterate(folded, table));
  const layout = word.length >= 3 ? fromWrongLayout(word) : null;
  return [...new Set([folded, ...latin, ...(layout ? [layout] : [])])];
};

interface Haystack {
  /** Each field on its own, so a word is never found across two of them. */
  fields: string[];
  /** Where a bare number may also be a name: "Microsoft 365". */
  names: string[];
  amounts: number[];
}

type Term = (row: Haystack) => boolean;

const inText = (fields: string[], words: string[]): boolean =>
  words.some((word) => {
    const tight = squeeze(word);
    return fields.some((field) => field.includes(word) || (tight.length >= 4 && squeeze(field).includes(tight)));
  });

/** "459", "459,5", "1,000.50" or "1 000"; null for anything else. */
const number = (text: string): { value: number; decimals: number } | null => {
  const grouped = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(text);
  const plain = grouped ? text.replace(/,/g, "") : text.replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(plain)) return null;
  return { value: Number(plain), decimals: plain.split(".")[1]?.length ?? 0 };
};

const cents = (value: number): number => Math.round(Math.abs(value) * 100);

/** The amount term of a word, or null when it is not about amounts. Signs are not looked at. */
const amountTerm = (word: string): ((amount: number) => boolean) | null => {
  const compare = /^(>=|<=|>|<|=)(.+)$/.exec(word);
  if (compare) {
    const found = number(compare[2]);
    if (!found) return null;
    const limit = cents(found.value);
    const operator = compare[1];
    return (amount) => {
      const value = cents(amount);
      if (operator === ">") return value > limit;
      if (operator === "<") return value < limit;
      if (operator === ">=") return value >= limit;
      if (operator === "<=") return value <= limit;
      return value === limit;
    };
  }
  const range = /^([\d.,]+)(?:-|–|\.\.)([\d.,]+)$/.exec(word);
  if (range) {
    const [from, to] = [number(range[1]), number(range[2])];
    if (!from || !to) return null;
    const [low, high] = [cents(from.value), cents(to.value)].sort((a, b) => a - b);
    // "100-200" takes 200.50 too: whole numbers mean whole units.
    const top = to.decimals || from.decimals ? high : high + 99;
    return (amount) => cents(amount) >= low && cents(amount) <= top;
  }
  const exact = number(word.replace(/^[+\-−]/, ""));
  if (!exact) return null;
  const wanted = cents(exact.value);
  const width = exact.decimals === 0 ? 99 : exact.decimals === 1 ? 9 : 0;
  return (amount) => cents(amount) >= wanted && cents(amount) <= wanted + width;
};

const CURRENCY_WORD = /^(zł|zl|pln|грн|uah|eur|usd|gbp|€|\$|£|₴)$/i;

const term = (word: string): Term => {
  const bare = word.replace(/(?<=\d)(zł|zl|pln|грн|uah|eur|usd|€|₴)$/i, "").replace(/^[$€£](?=\d)/, "");
  const amount = amountTerm(bare);
  const words = spellings(word);
  if (!amount) return (row) => inText(row.fields, words);
  const asName = /^\d+$/.test(word);
  return (row) => row.amounts.some(amount) || (asName && inText(row.names, words));
};

/** Groups of terms: any group is enough, every term of it is needed. Null when nothing is asked. */
const parse = (query: string): Term[][] | null => {
  const text = query
    .trim()
    // "1 000" is one number.
    .replace(/(?<=(?:^|[\s<>=])\d{1,3})[\s ](?=\d{3}(?![\d]))/g, "")
    .replace(/(>=|<=|>|<|=)\s+/g, "$1");
  // A comma between two digits is a decimal comma, not "or".
  const groups = text
    .split(/(?<!\d),|,(?!\d)|;/)
    .map((group) => {
      const words = group.split(/\s+/).filter(Boolean);
      const hasNumber = words.some((word) => /\d/.test(word));
      return words.filter((word) => !(hasNumber && CURRENCY_WORD.test(word))).map(term);
    })
    .filter((group) => group.length > 0);
  return groups.length ? groups : null;
};

/**
 * Whether a row matches what was typed. `stored` are the rows in their own currencies: a list shown
 * in one currency is still searched by the amount the bank wrote, as well as by the one shown.
 */
export const searchMatcher = (
  query: string,
  categoryName: (id: string) => string,
  stored: readonly { id: string; amount: number }[] = []
): ((row: Searchable) => boolean) => {
  const groups = parse(query);
  if (!groups) return () => true;
  const own = new Map(stored.map((row) => [row.id, row.amount]));
  return (row) => {
    const names = [merchantName(row), row.note ?? "", ...(row.labels ?? [])].map(fold);
    const haystack: Haystack = {
      names,
      fields: [...names, ...[row.merchant, row.description, row.counterparty ?? "", row.category, categoryName(row.category), row.accountAlias].map(fold)],
      amounts: [row.amount, own.get(row.id) ?? row.amount],
    };
    return groups.some((group) => group.every((matches) => matches(haystack)));
  };
};
