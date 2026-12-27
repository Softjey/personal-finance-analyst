"use client";

/** The assistant page offers our chat; this is the way to connecting one's own. */
import { PlugIcon } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n-context";

export function ConnectLink() {
  const { t } = useI18n();
  return (
    <Button asChild>
      <Link href="/connect">
        <PlugIcon aria-hidden="true" className="size-4" />
        {t("nav.connect")}
      </Link>
    </Button>
  );
}
