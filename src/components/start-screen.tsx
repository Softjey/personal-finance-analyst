"use client";

import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";
import { DemoButton } from "@/components/demo-button";
import { Notices } from "@/components/manual/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAccount } from "@/lib/account-context";
import { accountHref, ADD_ACCOUNT_PATH, signInHref, UPLOAD_PATH } from "@/lib/demo/start";
import { useI18n } from "@/lib/i18n-context";

const startLink = "inline-block py-1.5 text-ui font-semibold text-primary underline";

/** All a data page shows while there is no data: how to get some. */
export function StartScreen() {
  const { t } = useI18n();
  const { signedIn } = useAccount();
  return (
    // Centred in whatever the page leaves between its top and the footer.
    <div className="flex flex-1 flex-col items-center justify-center">
      <Card className="flex w-full max-w-[560px] flex-col items-center gap-3.5 px-8 py-10 text-center max-sm:px-4.5 max-sm:py-7">
        <BrandLogo size={30} className="size-[60px] rounded-card" />
        <h1 className="text-[30px] leading-[1.2] text-balance max-sm:text-2xl">{t("empty.title")}</h1>
        <p className="max-w-[420px] leading-[1.5] text-balance text-ink-2">{t("empty.body")}</p>
        <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2.5 max-sm:flex-col max-sm:self-stretch">
          <Button asChild variant="default" size="lg" className="max-sm:w-full">
            <Link href={accountHref(signedIn, UPLOAD_PATH)}>{t("empty.upload")}</Link>
          </Button>
          <DemoButton method="POST" size="lg" className="max-sm:w-full" label={t("empty.demo")} />
        </div>
        <p className="text-ui text-muted-foreground">{t("empty.demo.note")}</p>
        <Link href={accountHref(signedIn, ADD_ACCOUNT_PATH)} className={startLink}>
          {t("empty.manual")}
        </Link>
        {!signedIn && (
          <p className="w-full border-t pt-2.5 text-ui text-muted-foreground">
            {t("empty.account")}{" "}
            <Link href={signInHref("/", "signin")} className={startLink}>
              {t("empty.signin")}
            </Link>
          </p>
        )}
      </Card>
      {/* Deleting the last account leads here: its Undo must stay on screen. */}
      <Notices />
    </div>
  );
}
