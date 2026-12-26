/**
 * A payee's name out of the bank's wording, so one payee is one payee ("PRZELEW ZUS SKŁADKI 01/2026" and
 * "… 02/2026" are both "Zus Składki"). Display and grouping only: duplicates and rules keep the raw text.
 */

/** Words that say how money moved, not who got it. Written without diacritics. */
const OPERATIONS = [
  "zakup przy uzyciu karty", "zakup karta", "platnosc karta", "platnosc blik",
  "przelew wychodzacy", "przelew przychodzacy", "przelew wlasny", "przelew na telefon", "przelew",
  "blik", "card payment to", "card payment", "card purchase", "pos",
  "оплата карткою", "оплата", "переказ на картку", "переказ",
];
/** ISO 3166 codes of the places card statements name. Not every pair of letters: "CO" or "OK" may be a name. */
const COUNTRIES = new Set(
  ("AT AU BE BG CA CH CN CY CZ DE DK EE ES FI FR GB GE GR HK HR HU IE IL IS IT JP LT LU LV MD ME MT NL NO NZ PL PT RO RS SE SG SI SK TH TR UA UK US").split(" ")
);
const CURRENCIES = new Set("AED CAD CHF CZK DKK EUR GBP GEL HUF JPY KZT NOK PLN RON SEK TRY UAH USD".split(" "));

/** Same length as the input, so a match in it can be cut out of the original. */
const fold = (text: string): string =>
  Array.from(text.normalize("NFC"), (char) => {
    if (char === "ł" || char === "Ł") return "l";
    const base = char.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    return base.length === 1 ? base : char;
  }).join("");

const EDGE = "(?![\\p{L}\\p{N}])";
const LEADING = new RegExp(`^[\\s.,:;/*-]*(?:${OPERATIONS.join("|")})${EDGE}`, "u");

const REMOVED: RegExp[] = [
  // Dates, months and card masks.
  /\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[./-]\d{1,2}[./-](?:\d{4}|\d{2})\b|\b(?:0?[1-9]|1[0-2])\/(?:19|20)\d{2}\b/g,
  /(?:\d{4}[\s-]?)?(?:[*•]+|X{4,})[\s*•X-]*\d{2,4}\b/g,
  // Legal forms.
  /(?<![\p{L}\p{N}])(?:sp\.?\s*z\s*o\.?\s*o\.?|sp\.\s*[jk]\.|s\.\s*a\.|ltd\.?|llc|gmbh|тов|фоп)(?![\p{L}\p{N}])/giu,
  // References: letters and three or more digits run together, six characters or longer.
  /(?<![\p{L}\p{N}])(?=[\p{L}\p{N}-]{6})(?=[\p{L}-]*\p{N}(?:[\p{L}-]*\p{N}){2})(?=[\p{N}-]*\p{L})[\p{L}\p{N}-]+/gu,
  // Numbers on their own, with the "nr" before them. 365 is part of product names.
  /(?<![\p{L}\p{N}])(?:(?:nr|no)\.?\s*)?#?(?!365(?!\d))\d{3,}(?![\p{L}\p{N}])/giu,
];

const titleCase = (word: string): string =>
  CURRENCIES.has(word) ? word : word.toLowerCase().replace(/(?<![\p{L}\p{N}'’])\p{L}/gu, (letter) => letter.toUpperCase());

export const cleanMerchant = (text: string): string => {
  const original = text.normalize("NFC").trim();
  let left = original;
  for (let found = LEADING.exec(fold(left)); found; found = LEADING.exec(fold(left))) {
    // `fold` counts characters, not UTF-16 units.
    left = Array.from(left).slice(Array.from(found[0]).length).join("");
  }
  for (const pattern of REMOVED) left = left.replace(pattern, " ");
  const words = left.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
  if (words.length > 1 && COUNTRIES.has(words.at(-1)!)) words.pop();
  const name = words.join(" ").replace(/^[\s.,:;/*-]+|[\s,:;/*-]+$/g, "");
  if ((name.match(/\p{L}/gu)?.length ?? 0) < 3) return original;
  return /\p{Ll}/u.test(original) ? name : name.split(" ").map(titleCase).join(" ");
};

/**
 * The name to show and group a row by. A name that is just the statement's wording is cleaned; one the
 * person or a rule gave is kept as it is.
 */
export const merchantName = (row: { merchant: string; description: string; counterparty?: string | null }): string => {
  const merchant = row.merchant.trim();
  const fromStatement = merchant === row.description.trim() || merchant === row.counterparty?.trim();
  return fromStatement && merchant ? cleanMerchant(merchant) : merchant;
};
