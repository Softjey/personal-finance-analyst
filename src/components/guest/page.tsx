"use client";

import Link from "next/link";
import type { ComponentProps } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";

/** The white page of a visitor: a header, the content, sometimes a footer. */
export function GuestPage({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("guest flex min-h-dvh flex-col px-6 py-3", className)} {...props} />;
}

/** The mark and the name, leading back to the start. */
export function GuestBrand() {
  return (
    <Link href="/" className="flex items-center gap-2.5 rounded-lg text-base font-semibold">
      <BrandLogo size={16} className="rounded-lg" />
      My Finance
    </Link>
  );
}

export function PrivacyFooter() {
  const { t } = useI18n();
  return (
    <footer className="flex justify-center text-xs">
      <Link href="/privacy" className="flex min-h-11 items-center text-muted-foreground hover:underline">
        {t("footer.privacy.about")}
      </Link>
    </footer>
  );
}

/** The buttons of a guest page: larger and calmer than the dense ones of the dashboard. */
export const guestButton = "inline-flex items-center justify-center gap-2 rounded-lg text-center text-sm font-medium";
