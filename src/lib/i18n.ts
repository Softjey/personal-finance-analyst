import { aiStrings } from "./i18n/ai";
import { authStrings } from "./i18n/auth";
import { categoryStrings } from "./i18n/categories";
import { categoryViewStrings } from "./i18n/category-view";
import { chatStrings } from "./i18n/chat";
import { coreStrings } from "./i18n/core";
import { importStrings } from "./i18n/import";
import { mcpStrings } from "./i18n/mcp";
import { settingsStrings } from "./i18n/settings";
import { transactionsStrings } from "./i18n/transactions";
import type { Lang, Strings } from "./i18n/types";

export type { Lang } from "./i18n/types";

export const LANGS: readonly Lang[] = ["uk", "en"] as const;

export const LANG_LABELS: Record<Lang, string> = {
  uk: "UA",
  en: "EN",
};

/** Intl locale used for number/currency/percent formatting per language. */
export const LANG_LOCALE: Record<Lang, string> = {
  uk: "uk-UA",
  en: "en-US",
};

export const DEFAULT_LANG: Lang = "uk";

const modules: Strings[] = [coreStrings, categoryStrings, importStrings, chatStrings, mcpStrings, settingsStrings, transactionsStrings, aiStrings, authStrings, categoryViewStrings];

export const translations: Strings = {
  uk: Object.assign({}, ...modules.map((module) => module.uk)),
  en: Object.assign({}, ...modules.map((module) => module.en)),
};

export type TranslateParams = Record<string, string | number>;

/** Look up `key` for `lang`, interpolating `{name}` placeholders from `params`. */
export const translate = (lang: Lang, key: string, params?: TranslateParams): string => {
  const template = translations[lang][key] ?? translations[DEFAULT_LANG][key] ?? key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match
  );
};
