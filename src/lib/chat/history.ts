/**
 * Stored turns as the messages sent to the model. They are replayed as they were, so that provider
 * caches hit and thinking blocks stay valid.
 */
import type { Lang } from "@/lib/i18n/types";
import type { ModelMessage, UIMessage } from "ai";

export interface StoredMessage {
  /** What the interface shows. */
  ui: UIMessage;
  /** What the model is sent. */
  model: ModelMessage[];
  /** First user message: the language the system prompt was written in. */
  lang?: Lang;
  /** Answers: hash of the system prompt, tools and model they were made with. */
  prefix?: string;
}

/** Shortening moves in steps of this many turns, so the cached start of a chat changes rarely. */
const STEP = 4;
/** At least this many latest turns keep their tool results whole. */
const KEEP = 2;
const SHORT_CHARS = 1500;

/** Thinking is bound to what came before it: if that changed, it must not be sent again. */
const withoutReasoning = (messages: ModelMessage[]): ModelMessage[] =>
  messages.flatMap((message) => {
    if (message.role !== "assistant" || typeof message.content === "string") return [message];
    const content = message.content.filter((part) => part.type !== "reasoning" && part.type !== "reasoning-file");
    return content.length ? [{ ...message, content }] : [];
  });

/**
 * A provider rejects a tool call without a result and an answer that is only thinking, and the chat
 * would then fail for good. A call that was cut off (length, filter, lost connection) gets a result;
 * the call itself stays, so thinking blocks around it remain valid.
 */
const replayable = (messages: ModelMessage[]): ModelMessage[] => {
  const answered = new Set(
    messages.flatMap((message) =>
      typeof message.content === "string"
        ? []
        : message.content.flatMap((part) => (part.type === "tool-result" ? [part.toolCallId] : []))
    )
  );
  const copy = [...messages];
  return messages.flatMap((message, index): ModelMessage[] => {
    if (message.role === "tool") return [copy[index]];
    if (message.role !== "assistant" || typeof message.content === "string") return [message];
    if (message.content.every((part) => part.type === "reasoning" || part.type === "reasoning-file")) return [];
    const open = message.content.flatMap((part) =>
      part.type === "tool-call" && !answered.has(part.toolCallId) ? [part] : []
    );
    if (open.length === 0) return [message];
    const results = open.map(({ toolCallId, toolName }) => ({
      type: "tool-result" as const,
      toolCallId,
      toolName,
      output: { type: "error-text" as const, value: "Interrupted: this call did not finish." },
    }));
    // Calls of one answer have their results in the one tool message after it.
    const next = copy[index + 1];
    if (next?.role !== "tool") return [message, { role: "tool", content: results }];
    copy[index + 1] = { ...next, content: [...next.content, ...results] };
    return [message];
  });
};

const shortened = (messages: ModelMessage[]): ModelMessage[] =>
  messages.map((message) => {
    if (message.role !== "tool") return message;
    return {
      ...message,
      content: message.content.map((part) => {
        if (part.type !== "tool-result") return part;
        const json = JSON.stringify(part.output);
        if (json.length <= SHORT_CHARS) return part;
        const value = `${json.slice(0, SHORT_CHARS / 2)}… [shortened; call the tool again if you need it]`;
        return { ...part, output: { type: "text" as const, value } };
      }),
    };
  });

/**
 * `shorten`: cut old large tool results here. Anthropic clears them on its side instead
 * (context editing), which does not disturb thinking blocks.
 */
export const modelHistory = (
  stored: readonly StoredMessage[],
  { prefix, shorten }: { prefix: string; shorten: boolean }
): ModelMessage[] => {
  const turns = stored.filter((message) => message.ui.role === "user").length;
  const boundary = shorten ? Math.max(0, Math.floor((turns - KEEP) / STEP) * STEP) : 0;
  let turn = -1;
  return stored.flatMap((message) => {
    if (message.ui.role === "user") turn += 1;
    let model = replayable(message.model);
    if (message.ui.role === "assistant" && message.prefix !== prefix) model = withoutReasoning(model);
    return turn < boundary ? shortened(model) : model;
  });
};

/** Characters that stay in the context for good: everything except tool results. */
export const historySize = (stored: readonly StoredMessage[]): number =>
  stored.reduce(
    (sum, message) =>
      sum + message.model.filter((item) => item.role !== "tool").reduce((size, item) => size + JSON.stringify(item).length, 0),
    0
  );
