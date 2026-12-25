"use client";

import { useSyncExternalStore } from "react";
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
      <body style={{ margin: 0, fontFamily: "Segoe UI, sans-serif", background: "#f4f6fb" }}>
        <main
          style={{
            minHeight: "100vh",
            display: "grid",
            placeItems: "center",
            padding: "24px",
          }}
        >
          <section
            style={{
              maxWidth: "680px",
              width: "100%",
              background: "#fff",
              border: "1px solid #d7dfec",
              borderRadius: "12px",
              padding: "20px",
            }}
          >
            <h1 style={{ marginTop: 0 }}>{t("error.title")}</h1>
            <p>{t("error.body")}</p>
            <p style={{ color: "#475569", fontSize: "0.92rem" }}>
              {error?.message || t("error.unknown")}
            </p>
            <button
              type="button"
              onClick={() => reset()}
              style={{
                marginTop: "10px",
                border: "none",
                borderRadius: "8px",
                background: "#0f766e",
                color: "#fff",
                padding: "10px 14px",
                cursor: "pointer",
              }}
            >
              {t("error.retry")}
            </button>
          </section>
        </main>
      </body>
    </html>
  );
}
