"use client";

/** The heading of a page that has no design of its own yet: its name in the current language. */
import type { ReactNode } from "react";
import { PageHeader } from "@/components/shared/page-header";
import { useI18n } from "@/lib/i18n-context";

export function NavHeader({ page, actions }: { page: string; actions?: ReactNode }) {
  const { t } = useI18n();
  return <PageHeader title={t(`nav.${page}`)} actions={actions} />;
}
