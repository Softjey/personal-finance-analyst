import { EUROPE } from "./europe";
import { POLAND, UKRAINE } from "./ua-pl";
import { COUNTRIES, type Bank, type CountryCode } from "./types";
import { WORLD } from "./world";

export * from "./types";
export { ANY_BANK_STEPS } from "./world";

/** When the sources were read. Banks move their menus: re-check before moving this date. */
export const CHECKED_ON = "2026-12-26";

export const BANKS: Bank[] = [...UKRAINE, ...POLAND, ...EUROPE, ...WORLD];

const LANGUAGE_COUNTRY: Record<string, CountryCode> = {
  uk: "UA",
  pl: "PL",
  de: "DE",
  cs: "CZ",
  sk: "SK",
  es: "ES",
  pt: "PT",
  it: "IT",
  fr: "FR",
  nl: "NL",
};

const isCountry = (code: string): code is CountryCode => (COUNTRIES as readonly string[]).includes(code);

/**
 * The country to show first, from the browser's language tags ("en-GB", "uk"). English comes last:
 * many browsers run in it wherever their owner lives. `fallback` is the interface language.
 */
export function likelyCountry(tags: readonly string[], fallback: string): CountryCode | null {
  const english = (tag: string) => tag.toLowerCase().startsWith("en");
  // Someone reading in Ukrainian or Polish on an English browser lives there rather than in the US or Britain.
  const chosen = english(fallback) ? [] : [fallback];
  for (const tag of [...tags.filter((item) => !english(item)), ...chosen, ...tags.filter(english)]) {
    const [language, ...rest] = tag.split("-");
    const region = rest.find((part) => part.length === 2)?.toUpperCase();
    if (region && region !== "INT" && isCountry(region)) return region;
    const country = LANGUAGE_COUNTRY[language.toLowerCase()];
    if (country) return country;
  }
  return LANGUAGE_COUNTRY[fallback] ?? null;
}

/** Countries in the order to show: the visitor's first, the international services last. */
export function countryOrder(first: CountryCode | null): CountryCode[] {
  if (!first) return [...COUNTRIES];
  return [first, ...COUNTRIES.filter((code) => code !== first)];
}

/** Lower case without accents, so "slaski" finds "Śląski". "ł" does not decompose by itself. */
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/ł/g, "l");

export function searchBanks(query: string, banks: Bank[] = BANKS): Bank[] {
  const needle = fold(query.trim());
  if (!needle) return banks;
  return banks.filter((bank) => [bank.name, ...(bank.aliases ?? [])].some((name) => fold(name).includes(needle)));
}
