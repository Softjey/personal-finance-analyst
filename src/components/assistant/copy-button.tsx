"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n-context";

/** Copies `text`; says so on the button, or shows that the browser refused. */
export function CopyButton({ text, label, variant = "outline", className }: { text: string; label: string; variant?: "outline" | "default"; className?: string }) {
  const { t } = useI18n();
  const [state, setState] = useState<{ text: string; ok: boolean } | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState({ text, ok: true });
    } catch {
      setState({ text, ok: false });
    }
  };
  return (
    <Button variant={variant} className={className} onClick={() => void copy()}>
      <span aria-live="polite">{state?.text !== text ? label : t(state.ok ? "mcp.copied" : "mcp.copy.failed")}</span>
    </Button>
  );
}
