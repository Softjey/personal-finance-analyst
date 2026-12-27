"use client";

import Link from "next/link";
import { DemoButton } from "@/components/demo-button";
import { Notices } from "@/components/manual/client";
import { Button } from "@/components/ui/button";
import { accountHref, ADD_ACCOUNT_PATH, signInHref, UPLOAD_PATH } from "@/lib/demo/start";
import { useI18n } from "@/lib/i18n-context";
import { LanguageSelect } from "./language-select";
import { GuestBrand, guestButton, GuestPage, PrivacyFooter } from "./page";

const action = `${guestButton} h-11 px-4.5`;

/** All a visitor without an account and without data sees: how to get some. No sidebar. */
export function GuestStart() {
  const { t } = useI18n();
  return (
    <GuestPage className="max-sm:px-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <GuestBrand />
        <div className="flex items-center gap-1">
          <LanguageSelect />
          <Link href={signInHref("/", "signin")} className="flex min-h-11 items-center px-1 text-sm font-medium hover:underline">
            {t("auth.signIn")}
          </Link>
        </div>
      </header>

      <main className="flex flex-1 flex-col items-center justify-center py-4">
        <div className="flex w-full max-w-[720px] flex-col items-center gap-3 text-center max-sm:items-start max-sm:text-left">
          <h1 className="mb-1 text-[40px] leading-[1.25] tracking-[-0.01em] max-sm:mb-0 max-sm:text-[34px] max-sm:leading-[1.18] max-sm:tracking-[-0.02em]">
            <span className="block">{t("empty.guest.title1")}</span>{" "}
            {/* One line on a wide screen, two on a phone. */}
            <span className="block text-balance">
              <span className="max-sm:block">{t("empty.guest.title2")}</span> <span className="max-sm:block">{t("empty.guest.title3")}</span>
            </span>
          </h1>
          <p className="mb-3 max-w-[440px] text-[15px] leading-[1.6] text-balance text-muted-foreground max-sm:mb-4 max-sm:max-w-none max-sm:text-base max-sm:leading-[1.55] max-sm:text-pretty">
            {t("empty.body")}
          </p>
          <div className="flex flex-wrap justify-center gap-2 max-sm:flex-col max-sm:self-stretch">
            <Button asChild variant="default" size="none" className={action}>
              <Link href={accountHref(false, UPLOAD_PATH)}>{t("empty.upload")}</Link>
            </Button>
            <DemoButton method="POST" size="none" className={`${action} text-foreground`} label={t("empty.demo")} />
          </div>
          <Link href={accountHref(false, ADD_ACCOUNT_PATH)} className="flex min-h-11 items-center text-ui text-muted-foreground underline max-sm:self-center max-sm:text-sm">
            {t("empty.manual")}
          </Link>
        </div>
      </main>

      <PrivacyFooter />
      {/* Deleting the last account leads here: its Undo must stay on screen. */}
      <Notices />
    </GuestPage>
  );
}
