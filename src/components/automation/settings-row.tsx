"use client";

/** The way to the page from «Налаштування». */
import { ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { useI18n } from "@/lib/i18n-context";

export function AutomationSettingsRow() {
  const { t } = useI18n();
  return (
    <Card className="p-0 max-sm:p-0">
      <Link href="/categories" className="flex min-h-14 items-center justify-between gap-3.5 rounded-card px-4.5 py-2 text-foreground hover:bg-hover hover:text-foreground max-sm:px-4">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-sm font-semibold">{t("nav.rules")}</span>
          <span className="text-xs text-muted-foreground">{t("auto.settings.hint")}</span>
        </span>
        <ChevronRightIcon aria-hidden="true" className="size-4.5 flex-none text-muted-foreground" />
      </Link>
    </Card>
  );
}
