"use client";

import Link from "next/link";
import { DemoButton } from "@/components/demo-button";
import { Notices } from "@/components/manual/client";
import { useAccount } from "@/lib/account-context";
import { accountHref, ADD_ACCOUNT_PATH, signInHref, UPLOAD_PATH } from "@/lib/demo/start";
import { useI18n } from "@/lib/i18n-context";

/** All a data page shows while there is no data: how to get some. */
export function StartScreen() {
  const { t } = useI18n();
  const { signedIn } = useAccount();
  return (
    <div className="start">
      <section className="card start-card">
        <span className="brand-mark start-mark">
          <svg width="30" height="30" viewBox="0 0 18 18" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 14V9M9 14V4M15 14v-6" />
          </svg>
        </span>
        <h1>{t("empty.title")}</h1>
        <p className="start-lead">{t("empty.body")}</p>
        <div className="start-actions">
          <Link href={accountHref(signedIn, UPLOAD_PATH)} className="btn primary">
            {t("empty.upload")}
          </Link>
          <DemoButton method="POST" className="btn" label={t("empty.demo")} />
        </div>
        <p className="sub">{t("empty.demo.note")}</p>
        <Link href={accountHref(signedIn, ADD_ACCOUNT_PATH)} className="start-link">
          {t("empty.manual")}
        </Link>
        {!signedIn && (
          <p className="sub start-signin">
            {t("empty.account")}{" "}
            <Link href={signInHref("/", "signin")} className="start-link">
              {t("empty.signin")}
            </Link>
          </p>
        )}
      </section>
      {/* Deleting the last account leads here: its Undo must stay on screen. */}
      <Notices />
    </div>
  );
}
