"use client";

/** Temporary stand-in until the import review screen is merged; it replaces this file. */
import { useRouter } from "next/navigation";
import { useState } from "react";

export function ImportReview({ draftId, onDone }: { draftId: string; onDone: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    setBusy(true);
    const response = await fetch(`/api/import/drafts/${encodeURIComponent(draftId)}/confirm`, { method: "POST" });
    setBusy(false);
    if (!response.ok) return;
    onDone();
    router.refresh();
  };
  return (
    <section className="card">
      <p className="sub">Import draft {draftId}</p>
      <button type="button" className="btn primary" disabled={busy} onClick={confirm}>
        Confirm
      </button>
    </section>
  );
}
