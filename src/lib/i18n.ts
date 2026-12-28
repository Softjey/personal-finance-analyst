import { accountsPageStrings } from "./i18n/accounts-page";
import { aiStrings } from "./i18n/ai";
import { assistantStrings } from "./i18n/assistant";
import { authStrings } from "./i18n/auth";
import { bankStrings } from "./i18n/banks";
import { categoryStrings } from "./i18n/categories";
import { categoryViewStrings } from "./i18n/category-view";
import { chartStrings } from "./i18n/charts";
import { chatStrings } from "./i18n/chat";
import { coreStrings } from "./i18n/core";
import { filterStrings } from "./i18n/filters";
import { importStrings } from "./i18n/import";
import { langStrings } from "./i18n/lang";
import { mcpStrings } from "./i18n/mcp";
import { onboardingStrings } from "./i18n/onboarding";
import { personalStrings } from "./i18n/personal";
import { accountsPagePl } from "./i18n/pl/accounts-page";
import { aiPl } from "./i18n/pl/ai";
import { assistantPl } from "./i18n/pl/assistant";
import { authPl } from "./i18n/pl/auth";
import { bankPl } from "./i18n/pl/banks";
import { categoryPl } from "./i18n/pl/categories";
import { categoryViewPl } from "./i18n/pl/category-view";
import { chartPl } from "./i18n/pl/charts";
import { chatPl } from "./i18n/pl/chat";
import { corePl } from "./i18n/pl/core";
import { filterPl } from "./i18n/pl/filters";
import { importPl } from "./i18n/pl/import";
import { langPl } from "./i18n/pl/lang";
import { mcpPl } from "./i18n/pl/mcp";
import { onboardingPl } from "./i18n/pl/onboarding";
import { personalPl } from "./i18n/pl/personal";
import { operationsPagePl } from "./i18n/pl/operations-page";
import { automationPagePl } from "./i18n/pl/automation-page";
import { sharedPl } from "./i18n/pl/shared";
import { settingsPl } from "./i18n/pl/settings";
import { startImportPl } from "./i18n/pl/start-import";
import { transactionsPl } from "./i18n/pl/transactions";
import { operationsPageStrings } from "./i18n/operations-page";
import { automationPageStrings } from "./i18n/automation-page";
import { sharedStrings } from "./i18n/shared";
import { settingsStrings } from "./i18n/settings";
import { startImportStrings } from "./i18n/start-import";
import { transactionsStrings } from "./i18n/transactions";
import { dashboardStrings } from "./i18n/dashboard";
import { dashboardPl } from "./i18n/pl/dashboard";
import { DEFAULT_LANG } from "./i18n/detect";
import type { Dictionary, Lang, Strings } from "./i18n/types";

export { DEFAULT_LANG, detectLang, isLang, LANGS, toLang } from "./i18n/detect";
export type { Lang } from "./i18n/types";

export const LANG_LABELS: Record<Lang, string> = {
  uk: "UA",
  en: "EN",
  pl: "PL",
};

export const LANG_NAMES: Record<Lang, string> = {
  uk: "Українська",
  en: "English",
  pl: "Polski",
};

/** What a button of the language switch needs beside its short label, for screen readers. */
export const langButtonProps = (option: Lang, current: Lang) => ({
  "aria-pressed": option === current,
  "aria-label": `${LANG_LABELS[option]} — ${LANG_NAMES[option]}`,
  title: LANG_NAMES[option],
  lang: option,
});

/** Intl locale used for number/currency/percent formatting per language. */
export const LANG_LOCALE: Record<Lang, string> = {
  uk: "uk-UA",
  en: "en-US",
  pl: "pl-PL",
};

const modules: Strings[] = [coreStrings, categoryStrings, importStrings, chatStrings, mcpStrings, settingsStrings, transactionsStrings, langStrings, aiStrings, authStrings, categoryViewStrings, filterStrings, personalStrings, startImportStrings, bankStrings, sharedStrings, accountsPageStrings, operationsPageStrings, chartStrings, dashboardStrings, assistantStrings, automationPageStrings, onboardingStrings];

const polish: Dictionary[] = [corePl, categoryPl, importPl, chatPl, mcpPl, settingsPl, transactionsPl, langPl, aiPl, authPl, categoryViewPl, filterPl, personalPl, startImportPl, bankPl, sharedPl, accountsPagePl, operationsPagePl, chartPl, dashboardPl, assistantPl, automationPagePl, onboardingPl];




export const translations: Record<Lang, Dictionary> = {
  uk: Object.assign({}, ...modules.map((module) => module.uk)),
  en: Object.assign({}, ...modules.map((module) => module.en)),
  pl: Object.assign({}, ...polish),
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
