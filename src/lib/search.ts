/** What the search of the transaction list matches: all words in any order, a comma meaning "or". */
import { normalizeText } from "@/lib/categorize";

/** `459` is any 459.xx, `459,00` exactly that, `>1000` and `<50` as written. Null when the word is no number. */
const amountTest = (word: string): ((amount: number) => boolean) | null => {
  const found = /^([<>])?(\d+)(?:[.,](\d{1,2}))?$/.exec(word);
  if (!found) return null;
  const [, sign, whole, cents] = found;
  const value = Number(`${whole}.${cents ?? 0}`);
  return (amount) => {
    const size = Math.abs(amount);
    if (sign === ">") return size > value;
    if (sign === "<") return size < value;
    return cents === undefined ? Math.floor(size + 0.001) === value : Math.abs(size - value) < 0.005;
  };
};

/**
 * A matcher for one query; `texts` are everything a row can be found by, `amount` is in its own currency.
 * A comma between digits is a decimal comma, not "or".
 */
export const searchMatcher = (query: string): ((texts: string[], amount: number) => boolean) => {
  const alternatives = query
    .split(/(?<!\d),|,(?!\d)|;/)
    .map((part) =>
      normalizeText(part.replace(/([<>])\s+(?=\d)/g, "$1"))
        .split(/\s+/)
        .filter(Boolean)
        .map((word) => ({ word, amount: amountTest(word) }))
    )
    .filter((words) => words.length);
  if (!alternatives.length) return () => true;
  return (texts, amount) => {
    const haystack = normalizeText(texts.join(" \n "));
    return alternatives.some((words) => words.every((item) => item.amount?.(amount) || haystack.includes(item.word)));
  };
};
