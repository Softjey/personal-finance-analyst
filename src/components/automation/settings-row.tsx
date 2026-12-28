"use client";

/** The way to the page from «Налаштування», a row of its «Загальне» group. */
import { ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n-context";

export function AutomationSettingsRow() {
  const { t } = useI18n();
  return (
    <div>
      <Link href="/categories" className="flex min-h-14 items-center justify-between gap-3.5 py-2 text-foreground hover:text-foreground">
        <span className="min-w-0 text-sm font-semibold">{t("nav.rules")}</span>
        <ChevronRightIcon aria-hidden="true" className="size-4.5 flex-none text-muted-foreground" />
      </Link>
    </div>
  );
}
