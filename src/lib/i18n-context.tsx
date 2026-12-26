"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import { useCatalog } from "@/lib/catalog-context";
import { setFormatLocale } from "@/lib/format";
import { DEFAULT_LANG, isLang, LANG_LOCALE, toLang, translate, translations, type Lang, type TranslateParams } from "@/lib/i18n";
import { LANG_COOKIE } from "@/lib/i18n/detect";

// The choice lives in a cookie, which the server reads too. It is also kept in localStorage, whose
// "storage" event tells the other open tabs. `chosen` covers browsers that refuse the cookie.
const listeners = new Set<() => void>();
let chosen: Lang | null = null;

export const cookieLang = (): Lang | null => {
  const value = document.cookie.match(new RegExp(`(?:^|; )${LANG_COOKIE}=([^;]*)`))?.[1];
  return isLang(value) ? value : null;
};

export const langStore = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    window.addEventListener("storage", listener);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", listener);
    };
  },
  /** The language of the page, for code outside React: a choice made here, or what the server detected. */
  getSnapshot(): Lang {
    return cookieLang() ?? chosen ?? toLang(document.documentElement.lang);
  },
  set(next: Lang): void {
    chosen = next;
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${LANG_COOKIE}=${next}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
    try {
      window.localStorage.setItem(LANG_COOKIE, next);
    } catch {
      // Storage switched off: the cookie is enough.
    }
    listeners.forEach((listener) => listener());
  },
};

interface I18nContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: string, params?: TranslateParams) => string;
  /** Display name of a category or category group id; anything else comes back unchanged. */
  categoryName: (id: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

/** `initial` is what the server rendered with, so hydration matches it. */
export function LanguageProvider({ initial = DEFAULT_LANG, children }: { initial?: Lang; children: React.ReactNode }) {
  const lang = useSyncExternalStore(
    langStore.subscribe,
    () => cookieLang() ?? chosen ?? initial,
    () => initial
  );

  // Keep number/currency formatting and <html lang> in sync with the active language.
  useEffect(() => {
    setFormatLocale(LANG_LOCALE[lang]);
    document.documentElement.lang = lang;
  }, [lang]);

  // Format synchronously on this render too, so the current pass uses the right locale.
  setFormatLocale(LANG_LOCALE[lang]);

  const setLang = useCallback((next: Lang) => langStore.set(next), []);

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      setLang,
      t: (key, params) => translate(lang, key, params),
      categoryName: (id) => translations[lang][`category.${id}`] ?? id,
    }),
    [lang, setLang]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error("useI18n must be used within a LanguageProvider");
  }
  const catalog = useCatalog();
  const categoryName = useCallback((id: string) => catalog.customName(id) ?? context.categoryName(id), [catalog, context]);
  // The formatters' locale is one per process. A server renders many visitors at once and may pause
  // between components, so every component that formats sets it again, right before it does: nothing
  // else runs between this call and the end of the component.
  setFormatLocale(LANG_LOCALE[context.lang]);
  return useMemo(() => ({ ...context, categoryName }), [context, categoryName]);
}
