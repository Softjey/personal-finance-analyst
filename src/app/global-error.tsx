"use client";

import { useSyncExternalStore } from "react";
import "./globals.css";
import { Button } from "@/components/ui/button";
import { cookieLang, langStore } from "@/lib/i18n-context";
import { DEFAULT_LANG, detectLang, translate } from "@/lib/i18n";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // This page replaces the whole document, so it finds the language itself.
  const lang = useSyncExternalStore(
    langStore.subscribe,
    () => cookieLang() ?? detectLang(null, navigator.languages.join(",")),
    () => DEFAULT_LANG
  );
  const t = (key: string) => translate(lang, key);

  return (
    <html lang={lang}>
      <body>
        <main className="grid min-h-screen place-items-center p-6">
          <section className="w-full max-w-[680px] rounded-xl border bg-card p-5">
            <h1 className="mb-4 text-[2em] font-bold">{t("error.title")}</h1>
            <p className="mb-4">{t("error.body")}</p>
            <p className="mb-4 text-sm text-muted-foreground">{error?.message || t("error.unknown")}</p>
            <Button variant="default" className="min-h-10" onClick={() => reset()}>
              {t("error.retry")}
            </Button>
          </section>
        </main>
      </body>
    </html>
  );
}
