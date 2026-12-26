/** The import page without React: the handoff to an assistant and what the page says is happening. */
import { askLink } from "@/components/mcp/ask-link";
import { ASSISTANTS } from "@/components/mcp/catalog";
import type { AssistantId } from "@/lib/oauth/assistants";

export const WAYS = ["own", "ours"] as const;
export type Way = (typeof WAYS)[number];
export const WAY_COOKIE = "pfa-import-way";
export const ASSISTANT_COOKIE = "pfa-import-assistant";

export const toWay = (value: unknown): Way | null => (WAYS.includes(value as Way) ? (value as Way) : null);
export const toAssistant = (value: unknown): AssistantId => ASSISTANTS.find((item) => item.id === value)?.id ?? "claude";

export interface Handoff {
  /** A web page to open after copying the request: it cannot take the text itself. */
  web?: string;
  /** A link each company documents that opens with the request already written. */
  app?: string;
}

/** Where a new chat starts in each web assistant. */
const HOME: Partial<Record<AssistantId, string>> = {
  claude: "https://claude.ai/new",
  chatgpt: "https://chatgpt.com/",
  gemini: "https://gemini.google.com/app",
  grok: "https://grok.com/",
  perplexity: "https://www.perplexity.ai/",
  mistral: "https://chat.mistral.ai/",
};

/** How to get the request to each assistant. Only documented links (`askLink`) carry the text. */
export const handoff = (assistant: AssistantId, request: string): Handoff => ({
  web: HOME[assistant],
  app: askLink(assistant, request) ?? undefined,
});

export interface ImportStatus {
  uploads: { id: string; name: string; rowCount: number }[];
  drafts: { id: string; files: string[] }[];
  questions: number;
  connections: { assistant: AssistantId | null; lastUsedAt: number | null }[];
}

export type Phase = "empty" | "received" | "reading" | "questions" | "ready";

/** `lastUsedAt` is saved at most once a minute, so "a moment ago" has to be generous. */
export const ACTIVE_MS = 3 * 60 * 1000;

export const phaseOf = (status: ImportStatus, now: number): Phase => {
  if (status.drafts.length) return status.questions > 0 ? "questions" : "ready";
  if (!status.uploads.length) return "empty";
  const active = status.connections.some((item) => item.lastUsedAt !== null && now - item.lastUsedAt < ACTIVE_MS);
  return active ? "reading" : "received";
};

/** Uploaded files that are not in a draft yet. A draft knows its files by name. */
export const waitingFiles = (status: ImportStatus): ImportStatus["uploads"] => {
  const drafted = new Set(status.drafts.flatMap((draft) => draft.files));
  return status.uploads.filter((upload) => !drafted.has(upload.name));
};
