"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n-context";

export default function NotFound() {
  const { t } = useI18n();
  return (
    <main className="grid min-h-screen place-content-center justify-items-center gap-3 p-6 text-center">
      <h1 className="text-[2em] font-bold">{t("notFound.title")}</h1>
      <p>{t("notFound.body")}</p>
      <Button asChild>
        <Link href="/">{t("notFound.home")}</Link>
      </Button>
    </main>
  );
}
