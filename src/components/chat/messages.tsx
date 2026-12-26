"use client";

import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { memo, useState } from "react";
import { ConfirmStep } from "@/components/changes/confirm-step";
import type { Counts } from "@/lib/history";
import { useI18n } from "@/lib/i18n-context";
import { hasDetails, preview } from "./logic";
import { Markdown } from "./markdown";

interface ToolPart {
  state: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
}

/** One thing the assistant did, in words, with the numbers behind it on request. */
function ToolStep({ tool, part, live }: { tool: string; part: ToolPart; live: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const failed = part.state === "output-error" || (part.output as { ok?: unknown } | undefined)?.ok === false;
  const running = live && part.state !== "output-available" && part.state !== "output-error";
  const label = t(`chat.tool.${tool}`);
  const input = (part.input ?? {}) as Record<string, unknown>;
  const { code, ...rest } = input;
  const pending = part.output as { needs_confirmation?: string; counts?: Counts } | undefined;

  return (
    <div className="chat-tool">
      <span className={running ? "chat-tool-label running" : "chat-tool-label"}>
        {label === `chat.tool.${tool}` ? t("chat.tool.other") : label}
        {running && "…"}
        {failed && <span className="negative"> · {t("chat.tool.failed")}</span>}
      </span>
      {pending?.needs_confirmation && !live && <ConfirmStep id={pending.needs_confirmation} counts={pending.counts} />}
      {hasDetails(tool) && <details onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary>{t("chat.how.title")}</summary>
        {/* Built only when opened: results can be large. */}
        {open && (
          <div className="chat-how">
            {typeof code === "string" && (
              <>
                <span className="eyebrow">{t("chat.how.code")}</span>
                <pre tabIndex={0}>{preview(code)}</pre>
              </>
            )}
            <span className="eyebrow">{t("chat.how.input")}</span>
            <pre tabIndex={0}>{preview(rest)}</pre>
            {(part.output !== undefined || part.errorText) && (
              <>
                <span className="eyebrow">{t("chat.how.result")}</span>
                <pre tabIndex={0}>{preview(part.errorText ?? part.output)}</pre>
              </>
            )}
          </div>
        )}
      </details>}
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

  return (
    <article className={user ? "chat-message user" : "chat-message"}>
      <h3 className="sr-only">{t(user ? "chat.message.you" : "chat.message.assistant")}</h3>
      {uploads?.length ? (
        <ul className="chips chat-attached" aria-label={t("chat.files.attached")}>
          {uploads.map((upload) => (
            <li key={upload.id} className="chip">
              {upload.name}
            </li>
          ))}
        </ul>
      ) : null}
      {message.parts.map((part, index) => {
        if (part.type === "text") {
          if (!part.text) return null;
          return user ? (
            <p key={index} className="chat-bubble">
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
