"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useAccount } from "@/lib/account-context";
import { accountHref, UPLOAD_PATH } from "@/lib/demo/start";
import { useFinance } from "@/lib/finance-context";
import { useI18n } from "@/lib/i18n-context";

/**
 * Loads (POST) or removes (DELETE) the demo data. After removal the browser goes to `after` with a
 * full load, so no filter, selection or address can still point at rows that are gone.
 */
export function DemoButton({ method, label, className, after = "/" }: { method: "POST" | "DELETE"; label: string; className: string; after?: string }) {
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
      <button type="button" className={className} disabled={working} onClick={run}>
        {working ? t(removing ? "demo.removing" : "empty.demo.loading") : label}
      </button>
      {failed && (
        <span className="sub negative" role="alert">
          {t(removing ? "demo.remove.error" : "empty.demo.error")}
        </span>
      )}
    </>
  );
}

/** On every page while demo data is shown: says so, removes it, or moves on to real statements. */
export function DemoBanner() {
  const { t } = useI18n();
  const { signedIn } = useAccount();
  const pathname = usePathname();
  return (
    <aside className="demo-banner">
      <strong>{t("demo.banner")}</strong>
      <div className="chips">
        <DemoButton method="DELETE" className="btn" label={t("demo.remove")} />
        {/* With an account, the chat already is where statements are uploaded. */}
        {!(signedIn && pathname === UPLOAD_PATH) && (
          <Link href={accountHref(signedIn, UPLOAD_PATH)} className="btn primary">
            {t("demo.upload")}
          </Link>
        )}
      </div>
    </aside>
  );
}

/** The same removal as a section of the settings page; nothing without demo data. */
export function DemoSettings() {
  const { t } = useI18n();
  if (!useFinance().isDemo) return null;
  return (
    <section className="card">
      <h2>{t("demo.settings.title")}</h2>
      <p className="sub">{t("demo.settings.body")}</p>
      <div className="chips">
        <DemoButton method="DELETE" className="btn" label={t("demo.remove")} />
      </div>
    </section>
  );
}
