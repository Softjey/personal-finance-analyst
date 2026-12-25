"use client";

import { useRef, useState } from "react";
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
  const [failed, setFailed] = useState(false);
  const code = useRef<HTMLElement>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      setFailed(false);
    } catch {
      // No clipboard (plain http, or refused): select the text, so copying it is one keystroke.
      setCopied(null);
      setFailed(true);
      if (code.current) window.getSelection()?.selectAllChildren(code.current);
    }
  };
  const idle = action ?? t("mcp.copy");
  const shown = failed ? t("mcp.copy.failed") : copied === text ? t("mcp.copied") : idle;
  const block = (
    <div className={action ? "mcp-copy mcp-command" : "mcp-copy"}>
      <code ref={code} tabIndex={0}>{text}</code>
      {!action && (
        <button type="button" className="chip" onClick={copy} aria-label={`${idle}: ${label ?? text}`}>
          <span aria-live="polite">{shown}</span>
        </button>
      )}
    </div>
  );
  if (!action) return block;
  return (
    <>
      {block}
      <button type="button" className={`btn mcp-cta ${quiet ? "" : "primary"}`} onClick={copy} aria-label={`${idle}: ${label ?? text}`}>
        <span aria-live="polite">{shown}</span>
      </button>
    </>
  );
}
