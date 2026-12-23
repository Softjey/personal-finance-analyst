"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useI18n } from "@/lib/i18n-context";

/** Loads (POST) or removes (DELETE) the demo data and re-reads the dataset. */
export function DemoButton({ method, label, className }: { method: "POST" | "DELETE"; label: string; className: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [refreshing, startTransition] = useTransition();

  const run = async () => {
    setBusy(true);
    setFailed(false);
    const response = await fetch("/api/demo", { method }).catch(() => null);
    setBusy(false);
    // A full reload after removal drops filters that point at accounts which no longer exist.
    if (response?.ok && method === "DELETE") window.location.reload();
    else if (response?.ok) startTransition(() => router.refresh());
    else setFailed(true);
  };

  return (
    <>
      <button type="button" className={className} disabled={busy || refreshing} onClick={run}>
        {label}
      </button>
      {failed && <span className="sub negative">{t("empty.demo.error")}</span>}
    </>
  );
}
