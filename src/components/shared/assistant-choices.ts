/** Which assistants to offer for one action, and how each gets the text. */
import { assistantInfo } from "@/components/mcp/catalog";
import { actionLink } from "@/components/mcp/ask-link";
import type { AssistantId } from "@/lib/oauth/assistants";

export type AssistantChoice =
  /** A new chat of that assistant with the text in its box. */
  | { kind: "link"; assistant: AssistantId; name: string; href: string; newTab: boolean }
  /** No way to open it with a text: the text is copied for the person to paste. */
  | { kind: "copy"; assistant: AssistantId; name: string; text: string }
  /** Nothing connected: our own chat, with the text in its box. */
  | { kind: "chat"; href: string };

/** Our chat itself: a bare "/chat" shows the list of connected assistants instead. */
export const OUR_CHAT = "/chat?view=chat";

export const chatHref = (prompt: string): string => `/chat?q=${encodeURIComponent(prompt)}`;

export const assistantChoices = (connected: readonly (AssistantId | null)[], prompt: string): AssistantChoice[] => {
  const unique = [...new Set(connected.filter((id): id is AssistantId => id !== null))];
  if (!unique.length) return [{ kind: "chat", href: chatHref(prompt) }];
  return unique.map((assistant) => {
    const { name } = assistantInfo(assistant);
    const href = actionLink(assistant, prompt);
    return href
      ? // Links into an app must open in place: a new tab would stay behind, empty.
        { kind: "link", assistant, name, href, newTab: href.startsWith("https:") }
      : { kind: "copy", assistant, name, text: prompt };
  });
};

/** Where "connect your assistant" leads: an account gets the dialog on the Assistant page, a guest the public page. */
export const connectHref = (signedIn: boolean): string => (signedIn ? "/chat?connect=all" : "/connect");
