"use client";

import Link from "next/link";
import { useI18n } from "@/lib/i18n-context";

export default function NotFound() {
  const { t } = useI18n();
  return (
    <main className="not-found">
      <h1>{t("notFound.title")}</h1>
      <p>{t("notFound.body")}</p>
      <Link className="btn" href="/">
        {t("notFound.home")}
      </Link>
    </main>
  );
}
