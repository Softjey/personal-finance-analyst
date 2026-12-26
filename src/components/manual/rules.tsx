"use client";

import Link from "next/link";
import { useI18n } from "@/lib/i18n-context";

/** The way from the transactions to the rules that categorise them. */
export function RulesSection() {
  const { t } = useI18n();
  return (
    <section className="card personal-link">
      <Link href="/rules" className="btn">
        {t("rules.link")} →
      </Link>
    </section>
  );
}
