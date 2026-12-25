"use client";

import Link from "next/link";
import { useI18n } from "@/lib/i18n-context";

/** For a guest: their data is tied to this browser until they sign up. */
export function GuestPrompt({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n();
  const link = (
    <Link href="/sign-in?next=/settings" className={compact ? "" : "btn primary"}>
      {t("account.guest.button")}
    </Link>
  );
  if (compact) {
    return (
      <p className="settings-reminder">
        <span>{t("account.guest.text")}</span>
        {link}
      </p>
    );
  }
  return (
    <section className="card">
      <h2>{t("account.guest.title")}</h2>
      <p className="sub">{t("account.guest.text")}</p>
      <p>{link}</p>
    </section>
  );
}
