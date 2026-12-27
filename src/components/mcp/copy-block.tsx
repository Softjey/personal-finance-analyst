"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";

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
    // A command keeps its two lines whole and scrolls sideways instead of breaking words.
    <div className={cn("flex items-start gap-2 rounded-[10px] border bg-background px-3 py-2.5", action && "mt-auto pb-1")}>
      <code
        ref={code}
        tabIndex={0}
        className={cn(
          "min-w-0 flex-1 text-ui select-all",
          action ? "overflow-x-auto text-xs leading-[1.7] whitespace-pre" : "whitespace-pre-wrap [overflow-wrap:anywhere]"
        )}
      >
        {text}
      </code>
      {!action && (
        <Button variant="chip" size="chip" className="flex-none" onClick={copy} aria-label={`${idle}: ${label ?? text}`}>
          <span aria-live="polite">{shown}</span>
        </Button>
      )}
    </div>
  );
  if (!action) return block;
  return (
    <>
      {block}
      <Button variant={quiet ? "outline" : "default"} className="min-h-11 text-center text-sm whitespace-normal" onClick={copy} aria-label={`${idle}: ${label ?? text}`}>
        <span aria-live="polite">{shown}</span>
      </Button>
    </>
  );
}
