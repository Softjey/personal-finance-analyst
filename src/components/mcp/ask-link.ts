import type { AssistantId } from "@/lib/oauth/assistants";

/**
 * Only the links each company documents (docs/ASSISTANTS.md). All of them fill in the message box
 * and leave sending to the person. ChatGPT, Gemini and the others document no such link: null.
 */
const ASK: Partial<Record<AssistantId, (text: string) => string>> = {
  claude: (text) => `claude://claude.ai/new?q=${encodeURIComponent(text)}`,
  "claude-code": (text) => `claude-cli://open?q=${encodeURIComponent(text)}`,
  codex: (text) => `codex://new?prompt=${encodeURIComponent(text)}`,
  cursor: (text) => `https://cursor.com/link/prompt?text=${encodeURIComponent(text)}`,
};

/** A link that opens the assistant with this question ready, or null when there is no official one. */
export const askLink = (assistant: AssistantId, text: string): string | null => ASK[assistant]?.(text) ?? null;

/**
 * The link of the buttons that hand an action to an assistant. ChatGPT's `?q=` is not documented by
 * OpenAI, so it is used only here, where the person asked for it, and not on the Connect page.
 */
export const actionLink = (assistant: AssistantId, text: string): string | null =>
  askLink(assistant, text) ?? (assistant === "chatgpt" ? `https://chatgpt.com/?q=${encodeURIComponent(text)}` : null);
