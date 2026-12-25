"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n-context";

export interface CopyBlockProps {
  text: string;
  label?: string;
  /** Makes copying the block's main action: a wide button under the text, with these words. */
  action?: string;
  /** A main action that was already done once, so it should not call for attention. */
  quiet?: boolean;
}

export function CopyBlock({ text, label, action, quiet }: CopyBlockProps) {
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
  const idle = action ?? t("mcp.copy");
  const block = (
    <div className={action ? "mcp-copy mcp-command" : "mcp-copy"}>
      <code tabIndex={0}>{text}</code>
      {!action && (
        <button type="button" className="chip" onClick={copy} aria-label={`${idle}: ${label ?? text}`}>
          <span aria-live="polite">{copied === text ? t("mcp.copied") : idle}</span>
        </button>
      )}
    </div>
  );
  if (!action) return block;
  return (
    <>
      {block}
      <button type="button" className={`btn mcp-cta ${quiet ? "" : "primary"}`} onClick={copy} aria-label={`${idle}: ${label ?? text}`}>
        <span aria-live="polite">{copied === text ? t("mcp.copied") : idle}</span>
      </button>
    </>
  );
}
