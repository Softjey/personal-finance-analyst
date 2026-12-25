"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { errorKey, reloadHome, send } from "@/components/settings/api";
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
      <Link href={signInHref(pathname, "signin")} className="btn primary account-sign-in">
        {t("auth.signIn")}
      </Link>
    );
  }
  const signOut = async () => {
    const { status } = await send("/api/account/sign-out", "POST");
    if (status === 200) reloadHome();
    else setError(errorKey(status));
  };
  return (
    <div className="account-nav">
      <Link href="/settings" className="account-email" title={email} aria-label={`${t("auth.nav.account")}: ${email}`}>
        {email}
      </Link>
      <button type="button" className="chip" onClick={() => void signOut()}>
        {t("auth.signOut")}
      </button>
      {error && (
        <p className="negative" role="alert">
          {t(error)}
        </p>
      )}
    </div>
  );
}
