"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n-context";

/** Set at build time; anything but a web address is ignored. */
export const REPO_URL = /^https?:\/\//.test(process.env.NEXT_PUBLIC_REPO_URL ?? "") ? process.env.NEXT_PUBLIC_REPO_URL : null;

export function AppFooter() {
  const { t } = useI18n();
  // On «Налаштування» the design puts it under the groups, in their column.
  const inColumn = usePathname() === "/settings";
  return (
    <footer className={cn("flex flex-wrap gap-4 text-xs text-muted-foreground [&_a]:underline", inColumn ? "mx-auto w-full max-w-[760px] px-1 py-2" : "mt-auto")}>
      <Link href="/privacy">{t("footer.privacy")}</Link>
      {REPO_URL && (
        <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
          {t("footer.source")}
        </a>
      )}
    </footer>
  );
}
