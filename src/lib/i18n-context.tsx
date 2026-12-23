"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import { setFormatLocale } from "@/lib/format";
import {
  DEFAULT_LANG,
  LANG_LOCALE,
  LANGS,
  translate,
  translations,
  type Lang,
  type TranslateParams,
} from "@/lib/i18n";

const STORAGE_KEY = "aba-lang";

const isLang = (value: string | null): value is Lang => value !== null && (LANGS as readonly string[]).includes(value);

// Persisted-language store backed by localStorage. Using an external store (rather than an
// effect that calls setState) keeps the server snapshot at DEFAULT_LANG to match SSR, then
// re-renders with the saved value on the client without cascading renders.
const listeners = new Set<() => void>();

export const langStore = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    window.addEventListener("storage", listener);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", listener);
    };
  },
  getSnapshot(): Lang {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isLang(stored) ? stored : DEFAULT_LANG;
  },
  getServerSnapshot(): Lang {
    return DEFAULT_LANG;
  },
  set(next: Lang): void {
    window.localStorage.setItem(STORAGE_KEY, next);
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

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const lang = useSyncExternalStore(langStore.subscribe, langStore.getSnapshot, langStore.getServerSnapshot);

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
  return context;
}
