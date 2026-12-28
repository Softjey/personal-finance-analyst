"use client";

/** The import card in the app's chat: the same component as in assistants, over the app's own routes. */
import { useRouter } from "next/navigation";
import { useMemo, useRef, useEffect } from "react";
import { useI18n } from "@/lib/i18n-context";
import type { ImportCard as Card } from "@/lib/import/chat/types";
import { ImportCard, type Bridge } from "./import-card";
import "./card.css";

const ask = async <T,>(url: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(url, init);
  if (response.status === 401 || response.status === 403) throw new Error("signed_out");
  if (!response.ok) throw new Error("failed");
  return (await response.json()) as T;
};

export function AppImportCard({ draftId, refresh, onFinished }: { draftId: string; refresh: unknown; onFinished: (card: Card) => void }) {
  const { lang } = useI18n();
  const router = useRouter();
  const finished = useRef(onFinished);
  useEffect(() => {
    finished.current = onFinished;
  });
  const bridge = useMemo<Bridge>(
    () => ({
      view: (id) => ask(`/api/import/card?draftId=${encodeURIComponent(id)}`),
      act: (action) =>
        ask("/api/import/card", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(action) }),
      openDashboard: () => router.push("/"),
      onFinished: (card) => {
        router.refresh();
        finished.current(card);
      },
    }),
    [router]
  );
  // The language of the page wins over the card's, which the server read from the same request.
  return <ImportCard key={`${draftId}-${lang}`} draftId={draftId} lang={lang} refresh={refresh} bridge={bridge} />;
}
