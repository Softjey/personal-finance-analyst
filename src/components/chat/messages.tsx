"use client";

import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { ChevronRightIcon, FileIcon } from "lucide-react";
import { memo } from "react";
import { ConfirmStep } from "@/components/changes/confirm-step";
import { ChartToolCard } from "@/components/charts-ai/chat-card";
import type { Counts } from "@/lib/history";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
import { hasDetails, preview } from "./logic";
import { Markdown } from "./markdown";

interface ToolPart {
  state: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
}

/** One thing the assistant did, in words, with the numbers behind it on request. */
const pre = "max-h-[260px] overflow-auto rounded-lg bg-line-soft p-2.5 text-xs leading-normal text-foreground";

function ToolStep({ tool, part, live }: { tool: string; part: ToolPart; live: boolean }) {
  const { t } = useI18n();
  const failed = part.state === "output-error" || (part.output as { ok?: unknown } | undefined)?.ok === false;
  const running = live && part.state !== "output-available" && part.state !== "output-error";
  const label = t(`chat.tool.${tool}`);
  const input = (part.input ?? {}) as Record<string, unknown>;
  const { code, ...rest } = input;
  const pending = part.output as { needs_confirmation?: string; counts?: Counts } | undefined;

  return (
    <div className="border-l-2 pl-2.5 text-ui leading-[1.55] text-muted-foreground">
      <span className={cn(running && "text-primary")}>
        {label === `chat.tool.${tool}` ? t("chat.tool.other") : label}
        {running && "…"}
        {failed && <span className="text-bad"> · {t("chat.tool.failed")}</span>}
      </span>
      {pending?.needs_confirmation && !live && <ConfirmStep id={pending.needs_confirmation} counts={pending.counts} />}
      <ChartToolCard tool={tool} input={part.input} output={part.output} />
      {hasDetails(tool) && (
        // The content is built only while open: results can be large.
        <Collapsible>
          <CollapsibleTrigger className="group/how flex cursor-pointer items-center gap-1 py-1 text-left text-xs">
            <ChevronRightIcon aria-hidden="true" className="size-3 flex-none group-data-[state=open]/how:rotate-90" />
            {t("chat.how.title")}
          </CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-1.5">
            {typeof code === "string" && (
              <>
                <span className="eyebrow">{t("chat.how.code")}</span>
                <pre tabIndex={0} className={pre}>{preview(code)}</pre>
              </>
            )}
            <span className="eyebrow">{t("chat.how.input")}</span>
            <pre tabIndex={0} className={pre}>{preview(rest)}</pre>
            {(part.output !== undefined || part.errorText) && (
              <>
                <span className="eyebrow">{t("chat.how.result")}</span>
                <pre tabIndex={0} className={pre}>{preview(part.errorText ?? part.output)}</pre>
              </>
            )}
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}

export const Message = memo(function Message({
  message,
  live,
  drafts,
  renderDraft,
}: {
  message: UIMessage;
  /** This answer is still arriving. */
  live: boolean;
  /** Ids of the drafts whose review follows this message, joined by commas. */
  drafts: string;
  renderDraft: (draftId: string) => React.ReactNode;
}) {
  const { t } = useI18n();
  const uploads = (message.metadata as { uploads?: { id: string; name: string }[] } | undefined)?.uploads;
  const user = message.role === "user";
  // `chat-message` is what the page scrolls by (use-follow.ts).
  return (
    <article className={cn("chat-message flex min-w-0 flex-col gap-2.5 text-sm leading-[1.6] [overflow-wrap:anywhere]", user && "items-end")}>
      <h3 className="sr-only">{t(user ? "chat.message.you" : "chat.message.assistant")}</h3>
      {uploads?.length ? (
        <ul className="flex max-w-[80%] flex-wrap justify-end gap-2" aria-label={t("chat.files.attached")}>
          {uploads.map((upload) => (
            <li key={upload.id} className="flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-ui font-semibold">
              <FileIcon aria-hidden="true" className="size-4.5 flex-none text-primary" />
              <span className="min-w-0 [overflow-wrap:anywhere]">{upload.name}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {message.parts.map((part, index) => {
        if (part.type === "text") {
          if (!part.text) return null;
          return user ? (
            <p key={index} className="max-w-[80%] rounded-[16px_16px_4px_16px] bg-muted px-3.5 py-2.5 leading-normal whitespace-pre-wrap">
              {part.text}
            </p>
          ) : (
            <Markdown key={index} text={part.text} />
          );
        }
        if (!isToolUIPart(part)) return null;
        return <ToolStep key={part.toolCallId} tool={String(getToolName(part))} part={part as ToolPart} live={live} />;
      })}
      {drafts && drafts.split(",").map(renderDraft)}
    </article>
  );
});
