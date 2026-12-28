"use client";

/** Counted words: Ukrainian and Polish have three forms, chosen by the language's own rules. */
import { useCallback } from "react";
import { useI18n } from "@/lib/i18n-context";
import { plural } from "./model";

/** `count("auto.ops", 3)` reads `auto.ops.few` with `{count}`. */
export function useCount(): (key: string, count: number, params?: Record<string, string | number>) => string {
  const { t, lang } = useI18n();
  return useCallback((key, count, params) => t(`${key}.${plural(lang, count)}`, { count, ...params }), [t, lang]);
}
