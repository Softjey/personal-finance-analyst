/** The import page without React: the handoff to an assistant and what the page says is happening. */
import { askLink } from "@/components/mcp/ask-link";
import { ASSISTANTS } from "@/components/mcp/catalog";
import type { ImportRecord } from "@/lib/import/service";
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

/** A file of the tray, as far as the page cares. */
export interface TrayFile {
  status: "waiting" | "uploading" | "done" | "error";
  upload?: { id: string };
}

export type View = "empty" | "waiting" | "assistant" | "error";

/**
 * What the start page shows. `waiting` counts the uploads on the server that no draft has yet. The
 * assistant step needs one of them, so a link to it cannot open an empty step. A failed file takes
 * the page over only when nothing else is there to continue with.
 */
export const viewOf = ({ step, waiting, tray }: { step: string | null; waiting: number; tray: readonly TrayFile[] }): View => {
  const busy = tray.some((file) => file.status === "waiting" || file.status === "uploading");
  if (busy || waiting > 0) return step === "assistant" && !busy ? "assistant" : "waiting";
  return tray.some((file) => file.status === "error") ? "error" : "empty";
};

/**
 * Who can be asked to import: one button for each connected assistant we know, and whether there is
 * only one we do not (`other`, asked "through AI"). Neither means the person has none.
 */
export const askable = (connections: ImportStatus["connections"]): { known: AssistantId[]; other: boolean } => {
  const known = [...new Set(connections.flatMap(({ assistant }) => (assistant ? [assistant] : [])))];
  return { known, other: known.length === 0 && connections.length > 0 };
};

/** Photos and screenshots have no rows to count. */
export const isPhoto = (name: string): boolean => /\.(jpe?g|png|webp|gif|hei[cf])$/i.test(name);

export interface HistoryRow {
  id: string;
  files: number;
  /** For the label of the cancel button, which has to say which import it means. */
  names: string[];
  added: number;
  accountsCreated: number;
  at: number;
  /** The assistant that made it; null when it was uploaded in the app, or nothing says. */
  via: string | null;
  undone: boolean;
}

/** One row for each import, newest first as the server lists them. */
export const historyRows = (imports: readonly (ImportRecord & { client?: string | null })[]): HistoryRow[] =>
  imports.map((item) => ({
    id: item.id,
    files: item.files.length,
    names: item.files,
    added: item.added,
    accountsCreated: item.accountsCreated,
    at: item.confirmedAt,
    via: ASSISTANTS.find((info) => info.id === item.client)?.name ?? null,
    undone: item.status === "undone",
  }));

/** "27 груд.", with the year once it is not this one. */
export const historyDate = (at: number, locale: string, now: number): string =>
  new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    ...(new Date(at).getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }),
  }).format(at);

/** The key of the plural form of `base` for `count`: `.one`, `.few`, `.many` or `.other`. */
export const pluralKey = (base: string, count: number, locale: string): string =>
  `${base}.${new Intl.PluralRules(locale).select(count)}`;
