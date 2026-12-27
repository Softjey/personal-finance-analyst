"use client";

/** TEMPORARY: the way to the regular payments until they are a tab of «Operations». */
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n-context";

export function RecurringLink() {
  const { t } = useI18n();
  return (
    <Button asChild>
      <Link href="/recurring">{t("nav.recurring")}</Link>
    </Button>
  );
}
