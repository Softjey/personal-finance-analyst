"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { useI18n } from "@/lib/i18n-context";

const STORAGE_KEY = "aba-key-reminder";
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const dismissed = () => window.localStorage.getItem(STORAGE_KEY) === "off";

/** A quiet note for people with real data and no access key; gone for good once closed. */
export function KeyReminder() {
  const { t } = useI18n();
  // Hidden in the server render, which cannot know whether it was closed.
  const hidden = useSyncExternalStore(subscribe, dismissed, () => true);
  if (hidden) return null;

  const dismiss = () => {
    window.localStorage.setItem(STORAGE_KEY, "off");
    listeners.forEach((listener) => listener());
  };

  return (
    <aside className="settings-reminder">
      <span>
        {t("settings.reminder.text")} <Link href="/settings">{t("settings.reminder.link")}</Link>
      </span>
      <button type="button" aria-label={t("settings.reminder.dismiss")} onClick={dismiss}>
        ✕
      </button>
    </aside>
  );
}
