"use client";

/**
 * A new chart made by our own chat without leaving the page. It is an ordinary chat: saved to the
 * history, and it can be continued there.
 */
import { useChat, type Chat } from "@ai-sdk/react";
import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { ArrowUpIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { OUR_CHAT } from "@/components/shared/assistant-choices";
import { ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n-context";
import { ChartToolCard } from "./chat-card";
import { REQUEST_CHARS } from "./chart-dialogs";

/** The newest chart the conversation drew. */
export const lastChart = (messages: readonly UIMessage[]) => {
  for (const message of [...messages].reverse()) {
    for (const part of [...message.parts].reverse()) {
      if (!isToolUIPart(part) || part.state !== "output-available") continue;
      const tool = String(getToolName(part));
      const ok = (part.output as { ok?: boolean } | undefined)?.ok;
      if (ok && (tool === "show_chart" || tool === "save_chart")) return { key: part.toolCallId, tool, input: part.input, output: part.output };
    }
  }
  return null;
};

export function PreviewDialog({
  chat,
  request,
  onClose,
  onLeave,
}: {
  /** Null while nothing was asked. */
  chat: Chat<UIMessage> | null;
  /** The words the person typed. */
  request: string;
  onClose: () => void;
  onLeave?: () => void;
}) {
  const { t } = useI18n();
  return (
    <ResponsiveDialog title={t("charts.dialog.create")} open={chat !== null} onOpenChange={(open) => !open && onClose()} size="md">
      {chat && <Preview key={chat.id} chat={chat} request={request} onLeave={onLeave} />}
    </ResponsiveDialog>
  );
}

function Preview({ chat, request, onLeave }: { chat: Chat<UIMessage>; request: string; onLeave?: () => void }) {
  const { t } = useI18n();
  const { messages, status, error, sendMessage } = useChat({ chat });
  const [text, setText] = useState("");
  const busy = status === "submitted" || status === "streaming";
  const chart = lastChart(messages);

  const send = () => {
    const change = text.trim();
    if (!change || busy) return;
    void sendMessage({ role: "user", parts: [{ type: "text", text: change }] });
    setText("");
  };

  return (
    <>
      <p className="self-end rounded-[14px] bg-muted px-3.5 py-2.5 text-ui">{request}</p>
      {chart && <ChartToolCard key={chart.key} tool={chart.tool} input={chart.input} output={chart.output} />}
      <p className="text-ui text-muted-foreground empty:hidden" role="status">
        {busy ? t("charts.preview.wait") : error ? t("charts.preview.failed") : chart ? "" : t("charts.preview.none")}
      </p>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <Input
          className="min-h-10 flex-1 rounded-[10px] text-ui"
          value={text}
          maxLength={REQUEST_CHARS}
          onChange={(event) => setText(event.target.value)}
          aria-label={t("charts.dialog.change.hint")}
          placeholder={t("charts.preview.change")}
        />
        <Button type="submit" size="icon" className="size-10 rounded-[10px]" disabled={busy || !text.trim()} aria-label={t("charts.preview.send")}>
          <ArrowUpIcon aria-hidden="true" className="size-4" />
        </Button>
      </form>
      <Link href={OUR_CHAT} className="mx-auto py-1 text-ui text-muted-foreground underline underline-offset-3" onClick={onLeave}>
        {t("charts.preview.open")}
      </Link>
    </>
  );
}
