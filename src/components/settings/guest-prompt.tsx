"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { useI18n } from "@/lib/i18n-context";

/** For a guest: their data is tied to this browser until they sign up. */
export function GuestPrompt({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n();
  if (compact) {
    return (
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-dashed border-input bg-card px-4 py-2.5 text-ui">
        <span>{t("account.guest.text")}</span>
        <Link href="/sign-in?next=/settings" className="font-semibold text-primary underline">
          {t("account.guest.button")}
        </Link>
      </p>
    );
  }
  return (
    <Card>
      <CardTitle>{t("account.guest.title")}</CardTitle>
      <p className="mt-1 mb-3 text-ui text-muted-foreground">{t("account.guest.text")}</p>
      <p>
        <Button asChild variant="default">
          <Link href="/sign-in?next=/settings">{t("account.guest.button")}</Link>
        </Button>
      </p>
    </Card>
  );
}
