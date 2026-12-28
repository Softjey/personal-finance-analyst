/** Pure helpers of the chat page, kept apart from React so they can be tested. */

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILES = 30;
// The image types too, so that an iPhone hands over a JPEG rather than HEIC.
export const ACCEPT = ".csv,.tsv,.txt,.xls,.xlsx,.pdf,.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp";

export const UPLOAD_ERRORS = [
  "unsupported_type", "too_big", "encrypted", "scanned_pdf", "empty", "too_many_rows", "too_many_pages",
  "zip_bomb", "corrupt", "timeout", "busy", "quota", "too_large", "invalid", "rate_limited", "forbidden_origin",
  "network", "sign_in_required", "internal",
  "heic", "image_too_big", "image_too_long", "too_many_scan_pages", "image_needs_ai", "image_too_dense", "unreadable",
  "ai_limit", "ai_failed",
] as const;

/** Failures that the same file can get past later; for the others "Retry" would only repeat the answer. */
export const canRetryUpload = (error: (typeof UPLOAD_ERRORS)[number] | undefined): boolean =>
  ["busy", "timeout", "quota", "invalid", "rate_limited", "network", "sign_in_required", "internal", "ai_limit", "ai_failed"].includes(error ?? "");

export const DRAFT_ERRORS = [
  "not_found", "needs_parser", "busy", "invalid", "too_large", "too_many_drafts", "not_a_draft", "unresolved",
  "forbidden", "rate_limited", "forbidden_origin", "network", "sign_in_required", "internal",
] as const;

export const CHAT_ERRORS = [
  "ai_off", "allowance_used", "budget_used", "rate_limited", "too_long", "busy", "chat_deleted", "forbidden_origin", "network",
  "sign_in_required", "internal",
] as const;

export type ChatErrorCode = (typeof CHAT_ERRORS)[number];

/**
 * The allowance state a failed answer proves, when it failed for lack of AI. The server can still
 * report a little allowance left that is too little for one request.
 */
export const noAiState = (
  failure: { code: ChatErrorCode; resetsAt: string | number | null } | null,
  weeklyReset: string | null
) => {
  if (!failure) return null;
  const reason = { ai_off: "not_configured", allowance_used: "user_limit", budget_used: "daily_budget" }[failure.code as string];
  if (!reason) return null;
  const sent = typeof failure.resetsAt === "string" ? failure.resetsAt : null;
  return {
    available: false,
    reason,
    limit: null,
    remaining: null,
    // The weekly date says nothing about when a shared budget comes back.
    resetsAt: sent ?? (reason === "user_limit" ? weeklyReset : null),
  };
};

/** The code in `{ error }` JSON, when it is one of `known`. */
export const codeFrom = <C extends string>(body: unknown, known: readonly C[]): C | null => {
  let value = body;
  if (typeof value === "string") {
    if (known.includes(value as C)) return value as C;
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  const code = (value as { error?: unknown } | null)?.error;
  return typeof code === "string" && known.includes(code as C) ? (code as C) : null;
};

/** What went wrong with a chat request: an HTTP error before the stream, or an error inside it. */
export const chatError = (error: Error): { code: ChatErrorCode; resetsAt: string | number | null } => {
  const body = (error as { responseBody?: unknown }).responseBody;
  const text = typeof body === "string" ? body : error.message;
  const code =
    codeFrom(text, CHAT_ERRORS) ?? (error.name === "TypeError" ? "network" : "internal");
  let resetsAt: string | number | null = null;
  try {
    resetsAt = (JSON.parse(text) as { resetsAt?: string | number | null }).resetsAt ?? null;
  } catch {
    // Not JSON: no date.
  }
  return { code, resetsAt };
};

/** Pages of this app; any other relative address is treated like a foreign one. */
const PAGES = ["", "chat", "connect", "settings", "privacy", "accounts", "categories", "transactions"];

/** How a link written by the assistant may be shown. */
export const linkKind = (href: string | undefined): "internal" | "external" | "none" => {
  if (!href) return "none";
  if (/^(https?:|mailto:)/i.test(href)) return "external";
  if (!href.startsWith("/") || href.startsWith("//") || href.includes("\\") || /[\u0000-\u001f\s]/.test(href)) return "none";
  return PAGES.includes(href.slice(1).split(/[/?#]/)[0]) ? "internal" : "none";
};

export const DRAFT_ID = /^[\w-]{1,80}$/;

/** Tools whose finished call leaves a draft for the user to review. */
const DRAFT_TOOLS = ["build_import_draft", "update_import_draft", "add_import_transactions", "apply_import_categories", "show_import"];

export const draftIdOf = (tool: string, part: { state?: string; input?: unknown; output?: unknown }): string | null => {
  if (!DRAFT_TOOLS.includes(tool) || part.state !== "output-available") return null;
  const output = part.output as { ok?: boolean; draftId?: unknown } | undefined;
  if (output?.ok === false) return null;
  const id = output?.draftId ?? (part.input as { draftId?: unknown } | undefined)?.draftId;
  return typeof id === "string" && DRAFT_ID.test(id) ? id : null;
};

/** Draft id -> the tool call after which its review belongs: the latest one that touched it. */
export const draftPlaces = (
  messages: readonly { parts: readonly { type: string }[] }[]
): Map<string, string> => {
  const places = new Map<string, string>();
  for (const message of messages) {
    for (const part of message.parts) {
      if (!part.type.startsWith("tool-")) continue;
      const call = part as unknown as { toolCallId: string; state: string; input?: unknown; output?: unknown };
      const id = draftIdOf(part.type.slice(5), call);
      if (id) places.set(id, call.toolCallId);
    }
  }
  return places;
};

const IMPORT_STEPS = [
  "list_import_files", "run_import_parser", "build_import_draft", "add_import_transactions",
  "list_uncategorized_merchants", "apply_import_categories", "update_import_draft", "get_import_draft",
  "show_import", "import_view", "import_action",
];

/** An import step's data is file ids and parser code; only results worth checking are offered. */
export const hasDetails = (tool: string): boolean => !IMPORT_STEPS.includes(tool);

export const MAX_TEXT_CHARS = 4000;

/** Without AI only files of known layouts can be imported; a message beside them has nobody to read it. */
export const canSubmit = (
  text: string,
  files: readonly { knownRecipe: boolean; parsed: boolean }[],
  blocked: boolean
): boolean => {
  if (text.trim().length > MAX_TEXT_CHARS) return false;
  if (blocked) return needsNoAi(files);
  return Boolean(text.trim()) || files.length > 0;
};

export const needsNoAi = (files: readonly { knownRecipe: boolean; parsed: boolean }[]): boolean =>
  files.length > 0 && files.every((file) => file.knownRecipe || file.parsed);

/**
 * Puts uploads already on the server into the tray, so that files added elsewhere (the import page
 * before a reload, another tab) are sent with the next message. Those already there are left alone.
 */
export const adoptable = <T extends { id: string }>(
  tray: readonly { upload?: { id: string } }[],
  uploads: readonly T[]
): T[] => {
  const held = new Set(tray.map((file) => file.upload?.id));
  return uploads.filter((upload) => !held.has(upload.id)).slice(0, Math.max(0, MAX_FILES - tray.length));
};

/** `crypto.randomUUID` is missing over plain http, which self-hosters may use. */
export const newId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");

/** Tool data for the "how this was calculated" panel, cut so a huge result cannot freeze the page. */
export const preview = (value: unknown, limit = 20_000): string => {
  const text = typeof value === "string" ? value : (JSON.stringify(value, null, 2) ?? "");
  return text.length > limit ? `${text.slice(0, limit)}\n…` : text;
};

/** Markdown read aloud as plain words, without addresses and table rules. */
export const plainText = (markdown: string): string =>
  markdown
    .replace(/!\[[^\]]*\](\([^)]*\)|\[[^\]]*\])/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/[*_#`|]+|:?-{3,}:?/g, " ")
    .replace(/\s+/g, " ")
    .trim();
