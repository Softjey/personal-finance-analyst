"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useI18n } from "@/lib/i18n-context";
import type { Lang } from "@/lib/i18n";

/** After a switch the server renders the page again, so its title and texts follow. */
export function LangSync({ server }: { server: Lang }) {
  const { lang } = useI18n();
  const router = useRouter();
  useEffect(() => {
    if (lang !== server) router.refresh();
  }, [lang, server, router]);
  return null;
}
