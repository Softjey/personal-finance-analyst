"use client";

import Link from "next/link";
import { useI18n } from "@/lib/i18n-context";

/** Set at build time; anything but a web address is ignored. */
export const REPO_URL = /^https?:\/\//.test(process.env.NEXT_PUBLIC_REPO_URL ?? "") ? process.env.NEXT_PUBLIC_REPO_URL : null;

export function AppFooter() {
  const { t } = useI18n();
  return (
    <footer className="mt-auto flex flex-wrap gap-4 text-xs text-muted-foreground [&_a]:underline">
      <Link href="/privacy">{t("footer.privacy")}</Link>
      {REPO_URL && (
        <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
          {t("footer.source")}
        </a>
      )}
    </footer>
  );
}
