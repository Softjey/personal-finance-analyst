"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n-context";

export function CopyBlock({ text, label }: { text: string; label?: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
    } catch {
      // No clipboard over plain http: the text can still be selected by hand.
      setCopied(null);
    }
  };
  return (
    <div className="mcp-copy">
      <code tabIndex={0}>{text}</code>
      <button type="button" className="chip" onClick={copy} aria-label={`${t("mcp.copy")}: ${label ?? text}`}>
        <span aria-live="polite">{t(copied === text ? "mcp.copied" : "mcp.copy")}</span>
      </button>
    </div>
  );
}
