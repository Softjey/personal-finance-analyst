/** The import page without React: the handoff to an assistant and what the page says is happening. */
import type { AssistantId } from "@/lib/oauth/assistants";

export const WAYS = ["own", "ours"] as const;
export type Way = (typeof WAYS)[number];
export const WAY_COOKIE = "pfa-import-way";
export const ASSISTANT_COOKIE = "pfa-import-assistant";

export const ASSISTANTS: readonly AssistantId[] = ["claude", "chatgpt", "claude-code", "codex", "cursor", "vscode"];
export const ASSISTANT_NAMES: Record<AssistantId, string> = {
  claude: "Claude",
  chatgpt: "ChatGPT",
  "claude-code": "Claude Code",
  codex: "Codex",
  cursor: "Cursor",
  vscode: "VS Code",
};

export const toWay = (value: unknown): Way | null => (WAYS.includes(value as Way) ? (value as Way) : null);
export const toAssistant = (value: unknown): AssistantId => (ASSISTANTS.includes(value as AssistantId) ? (value as AssistantId) : "claude");

export interface Handoff {
  /** A web page to open after copying the request: it cannot take the text itself. */
  web?: string;
  /** A link each company documents that opens with the request already written. */
  app?: string;
}

/**
 * How to get the request to each assistant. Only documented links carry text:
 * Claude desktop (support.claude.com, article 14729294), Claude Code (code.claude.com/docs/en/deep-links),
 * Codex (learn.chatgpt.com/docs/reference/commands), Cursor (cursor.com/docs/reference/deeplinks).
 */
export const handoff = (assistant: AssistantId, request: string): Handoff => {
  const text = encodeURIComponent(request);
  switch (assistant) {
    case "claude":
      return { web: "https://claude.ai/new", app: `claude://claude.ai/new?q=${text}` };
    case "chatgpt":
      return { web: "https://chatgpt.com/" };
    case "claude-code":
      return { app: `claude-cli://open?q=${text}` };
    case "codex":
      return { app: `codex://threads/new?prompt=${text}` };
    case "cursor":
      return { app: `https://cursor.com/link/prompt?text=${text}` };
    case "vscode":
      return {};
  }
};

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
