"use client";

/** The library's tab "Свій з асистентом": say what chart you want. */
import type { Chat } from "@ai-sdk/react";
import type { UIMessage } from "ai";
import { useState } from "react";
import { startChat } from "@/components/chat/store";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useAccount } from "@/lib/account-context";
import { useI18n } from "@/lib/i18n-context";
import { AssistantButtons } from "./assistant-buttons";
import { REQUEST_CHARS } from "./chart-dialogs";
import { PreviewDialog } from "./preview-dialog";

export function AssistantChartTab({
  initialText = "",
  onLeave,
}: {
  initialText?: string;
  /** A button led away from the page: close the dialog this tab is in. */
  onLeave?: () => void;
}) {
  const { t } = useI18n();
  const { assistants } = useAccount();
  const [text, setText] = useState(initialText);
  const [preview, setPreview] = useState<{ chat: Chat<UIMessage>; request: string } | null>(null);
  const request = text.trim();
  const connected = assistants.length > 0;
  const prompt = t("charts.prompt.create", { text: request });

  return (
    <div className="flex flex-col gap-3.5">
      <Textarea
        rows={connected ? 2 : 3}
        className="flex-none resize-none rounded-[10px] text-sm"
        maxLength={REQUEST_CHARS}
        value={text}
        onChange={(event) => setText(event.target.value)}
        aria-label={t("charts.dialog.create.hint")}
        placeholder={t("charts.dialog.create.hint")}
      />
      {connected && (
        <>
          <div className="flex flex-wrap gap-1.5">
            {[1, 2, 3].map((number) => (
              <Button key={number} className="min-h-[30px] rounded-full px-3 text-xs font-medium text-foreground" onClick={() => setText(t(`charts.example.${number}`))}>
                {t(`charts.example.${number}`)}
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{t("charts.dialog.create.note")}</p>
        </>
      )}
      <AssistantButtons
        prompt={prompt}
        disabled={!request}
        ours={t("charts.dialog.ours.create")}
        onOurs={() => setPreview({ chat: startChat(prompt), request })}
        onLeave={onLeave}
      />
      <PreviewDialog chat={preview?.chat ?? null} request={preview?.request ?? ""} onClose={() => setPreview(null)} onLeave={onLeave} />
    </div>
  );
}
