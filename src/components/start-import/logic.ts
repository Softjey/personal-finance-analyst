/** The import page without React: what it shows, whom it can ask and how the history reads. */
import { ASSISTANTS } from "@/components/mcp/catalog";
import type { ImportRecord } from "@/lib/import/service";
import type { AssistantId } from "@/lib/oauth/assistants";

/** What the page watches: the waiting files, the drafts, the past imports and the assistants. */
export interface ImportStatus {
  uploads: { id: string; name: string; rowCount: number; knownRecipe: boolean; parsed: boolean; unread?: number }[];
  drafts: { id: string; files: string[] }[];
  imports: ImportRecord[];
  connections: { assistant: AssistantId | null }[];
}

/** Uploaded files that are not in a draft yet. A draft knows its files by name. */
export const waitingFiles = (status: Pick<ImportStatus, "uploads" | "drafts">): ImportStatus["uploads"] => {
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
