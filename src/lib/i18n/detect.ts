/**
 * Which language a visitor gets: their own choice, else the browser's languages in their order of
 * preference, else English. Pure, so the server and the browser decide the same way.
 */
import type { Lang } from "./types";

export const LANGS = ["uk", "en", "pl"] as const satisfies readonly Lang[];

export const DEFAULT_LANG: Lang = "en";

/** Holds the visitor's manual choice; never set by detection. */
export const LANG_COOKIE = "pfa-lang";

export const isLang = (value: unknown): value is Lang => (LANGS as readonly unknown[]).includes(value);

export const toLang = (value: unknown): Lang => (isLang(value) ? value : DEFAULT_LANG);

/** The first supported language of an `Accept-Language` header: highest q first, ties in order. */
const preferred = (header: string): Lang | undefined =>
  header
    .slice(0, 1000)
    .split(",")
    .map((entry) => {
      const [tag, ...params] = entry.split(";").map((part) => part.trim().toLowerCase());
      const q = params.find((param) => param.startsWith("q="));
      // `pl-PL` is Polish; "q=0" (or nonsense) means "not this one".
      return { lang: tag.split("-")[0], q: q ? Number(q.slice(2)) || 0 : 1 };
    })
    .filter((entry) => entry.q > 0)
    .sort((a, b) => b.q - a.q)
    .map((entry) => entry.lang)
    .find(isLang);

export const detectLang = (choice: string | null | undefined, acceptLanguage: string | null | undefined): Lang =>
  isLang(choice) ? choice : (preferred(acceptLanguage ?? "") ?? DEFAULT_LANG);
