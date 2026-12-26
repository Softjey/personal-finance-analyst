/** Reading figures out of prose in Ukrainian, Polish and English. */

/** "12 345,67", "12,345.67", "1.234,5", "12.3k", "3 тис." -> numbers. */
const NUMBER = /(?<![\p{L}\d.,])\d{1,3}(?:(?:[ \u00a0\u202f'’]|[.,](?=\d{3}(?!\d)))\d{3})+(?:[.,]\d+)?(?!\d)|(?<![\p{L}\d.,])\d+(?:[.,]\d+)?/gu;
const MULTIPLIER = /^\s?(k\b|тис\b|тис\.|tys\b|tys\.|thousand\b|млн\b|mln\b|million\b)/iu;

export const parseNumber = (text: string): number => {
  let clean = text.replace(/[ \u00a0\u202f'’]/g, "");
  const comma = clean.lastIndexOf(",");
  const dot = clean.lastIndexOf(".");
  if (comma >= 0 && dot >= 0) {
    const thousands = comma > dot ? "." : ",";
    clean = clean.split(thousands).join("").replace(",", ".");
  } else if (comma >= 0 || dot >= 0) {
    const separator = comma >= 0 ? "," : ".";
    const parts = clean.split(separator);
    const thousands = parts.length > 2 || (parts[1].length === 3 && parts[0] !== "0");
    clean = thousands ? parts.join("") : parts.join(".");
  }
  return Number(clean);
};

export const numbersIn = (text: string): number[] => {
  // Dates and years are not figures.
  const prose = text.replace(/\b\d{4}-\d{2}(-\d{2})?\b|\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b/g, " ");
  return [...prose.matchAll(NUMBER)].map((match) => {
    const rest = prose.slice(match.index + match[0].length);
    const unit = MULTIPLIER.exec(rest)?.[1]?.toLowerCase();
    const factor = !unit ? 1 : /^(млн|mln|million)/.test(unit) ? 1_000_000 : 1000;
    return parseNumber(match[0]) * factor;
  });
};
