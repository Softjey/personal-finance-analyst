"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { errorKey, reloadHome, send } from "@/components/settings/api";
import { Button } from "@/components/ui/button";
import { useAccount } from "@/lib/account-context";
import { signInHref } from "@/lib/demo/start";
import { useI18n } from "@/lib/i18n-context";

/** The account line of the sidebar, which is also the header on a phone. */
export function AccountNav() {
  const { t } = useI18n();
  const { email } = useAccount();
  const pathname = usePathname();
  const [error, setError] = useState<string | null>(null);

  if (!email) {
    return (
      <Button asChild variant="default" className="max-md:ml-auto">
        <Link href={signInHref(pathname, "signin")}>{t("auth.signIn")}</Link>
      </Button>
    );
  }
  const signOut = async () => {
    const { status } = await send("/api/account/sign-out", "POST");
    if (status === 200) reloadHome();
    else setError(errorKey(status));
  };
  return (
    // Signed in on a narrow screen, the address and signing out are in Settings: the header stays one row.
    <div className="flex flex-wrap items-center justify-between gap-2 max-md:hidden">
      <Link href="/settings" className="min-w-0 flex-1 truncate py-1.5 text-xs underline" title={email} aria-label={`${t("auth.nav.account")}: ${email}`}>
        {email}
      </Link>
      <Button variant="chip" size="chip" onClick={() => void signOut()}>
        {t("auth.signOut")}
      </Button>
      {error && (
        <p className="text-ui text-bad" role="alert">
          {t(error)}
        </p>
      )}
    </div>
  );
}
