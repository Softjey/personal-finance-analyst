"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Chips } from "@/components/bits";
import { Button } from "@/components/ui/button";
import { useAccount } from "@/lib/account-context";
import { signInHref, UPLOAD_PATH } from "@/lib/demo/start";
import { useI18n } from "@/lib/i18n-context";

/**
 * Loads (POST) or removes (DELETE) the demo data. After removal the browser goes to `after` with a
 * full load, so no filter, selection or address can still point at rows that are gone.
 */
export function DemoButton({
  method,
  label,
  after = "/",
  ...button
}: Pick<React.ComponentProps<typeof Button>, "variant" | "size" | "className"> & { method: "POST" | "DELETE"; label: string; after?: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const removing = method === "DELETE";

  const run = async () => {
    setBusy(true);
    setFailed(false);
    const response = await fetch("/api/demo", { method }).catch(() => null);
    // Still busy: the button must not come back while the next page loads.
    if (response?.ok && removing) return window.location.assign(after);
    setBusy(false);
    // 409: real data appeared elsewhere (another tab), so show it instead.
    if (response?.ok || response?.status === 409) startTransition(() => router.refresh());
    else setFailed(true);
  };

  const working = busy || refreshing;
  return (
    <>
      <Button {...button} disabled={working} onClick={run}>
        {working ? t(removing ? "demo.removing" : "empty.demo.loading") : label}
      </Button>
      {failed && (
        <span className="basis-full text-ui text-bad max-sm:col-span-full max-sm:row-start-2 [order:1]" role="alert">
          {t(removing ? "demo.remove.error" : "empty.demo.error")}
        </span>
      )}
    </>
  );
}

/**
 * On every page while demo data is shown. Without an account there is only demo data, so the one way on
 * is to create one; an account that loaded the demo removes it or moves on to its own statements.
 */
export function DemoBanner() {
  const { t } = useI18n();
  const { signedIn } = useAccount();
  const pathname = usePathname();
  return (
    <aside className="flex flex-none flex-wrap items-center justify-between gap-x-3 gap-y-2 bg-banner px-6 py-2.5 text-ui font-semibold text-banner-ink max-md:-mt-1 max-md:px-3.5 max-md:py-2 max-md:[margin-inline:calc(var(--page-gutter,16px)*-1)]">
      <strong className="font-semibold">{t("demo.banner")}</strong>
      {!signedIn ? (
        <Button asChild variant="default" size="none" className="flex min-h-[34px] items-center rounded-[10px] px-3.5 hover:text-primary-foreground">
          <Link href={signInHref(pathname, "signup")}>{t("account.guest.button")}</Link>
        </Button>
      ) : (
        /* Narrow screens: both ways out side by side, so the banner stays two rows high. */
        <Chips className="max-md:basis-full max-md:[&>*]:min-w-0 max-md:[&>*]:flex-1 max-md:[&>*]:whitespace-normal max-sm:grid max-sm:w-full max-sm:auto-cols-fr max-sm:grid-flow-col max-sm:[&>[data-slot=button]]:min-h-11">
          <DemoButton method="DELETE" label={t("demo.remove")} />
          {pathname !== UPLOAD_PATH && (
            <Button asChild variant="default">
              <Link href={UPLOAD_PATH}>{t("demo.upload")}</Link>
            </Button>
          )}
        </Chips>
      )}
    </aside>
  );
}
