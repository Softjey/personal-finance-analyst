"use client";

/**
 * State of the chat page kept outside React: the dashboard layout remounts everything when the
 * first data appears, and a running answer or upload must survive that and page changes.
 */
import { Chat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useSyncExternalStore } from "react";
import { langStore } from "@/lib/i18n-context";
import { shrinkPicture } from "./shrink";
import { codeFrom, MAX_FILE_BYTES, MAX_FILES, adoptable, newId, UPLOAD_ERRORS } from "./logic";

export interface UploadedFile {
  id: string;
  name: string;
  knownRecipe: boolean;
  parsed: boolean;
  /** Rows of a picture that could not be read. */
  unread?: number;
}

export interface FileItem {
  key: string;
  name: string;
  status: "waiting" | "uploading" | "done" | "error";
  percent: number;
  upload?: UploadedFile;
  error?: (typeof UPLOAD_ERRORS)[number];
}

interface State {
  chat: Chat<UIMessage> | null;
  files: FileItem[];
  /** Files that did not fit in the tray. */
  overflow: boolean;
  text: string;
  /** Draft shown outside the conversation: a no-AI import or `/chat?draft=`. */
  draftId: string | null;
  /** How many messages there were when it appeared: its place in the conversation. */
  draftAt: number | null;
  /** Drafts the user confirmed or discarded in this tab. */
  done: readonly string[];
  discarded: readonly string[];
}

const STORAGE_KEY = "pfa-chat";
const initial: State = { chat: null, files: [], overflow: false, text: "", draftId: null, draftAt: null, done: [], discarded: [] };

let state = initial;
const listeners = new Set<() => void>();
const update = (patch: Partial<State> | ((current: State) => Partial<State>)) => {
  state = { ...state, ...(typeof patch === "function" ? patch(state) : patch) };
  listeners.forEach((listener) => listener());
};

export const useChatStore = (): State =>
  useSyncExternalStore(
    (listener) => (listeners.add(listener), () => void listeners.delete(listener)),
    () => state,
    () => initial
  );

export const setText = (text: string) => update({ text });
export const setDraft = (draftId: string | null) => {
  if (draftId === state.draftId) return;
  update({ draftId, draftAt: state.chat?.messages.length ?? null });
  if (window.location.pathname === "/chat") {
    window.history.replaceState(null, "", draftId ? `/chat?view=chat&draft=${draftId}` : "/chat?view=chat");
  }
};
export const finishDraft = (draftId: string) => {
  update((current) => ({ done: [...current.done, draftId] }));
  // A reload must not bring the finished review back.
  if (window.location.pathname === "/chat") window.history.replaceState(null, "", "/chat?view=chat");
};
export const discardDraft = (draftId: string) => {
  update((current) => ({ discarded: [...current.discarded, draftId] }));
  if (state.draftId === draftId) setDraft(null);
};

/* ---------- Conversations ---------- */

/** Chats opened in this tab, so an answer keeps arriving while another chat is shown. */
const chats = new Map<string, Chat<UIMessage>>();

const createChat = (id: string, messages: UIMessage[] = []): Chat<UIMessage> => {
  const chat = new Chat<UIMessage>({
    id,
    messages,
    generateId: newId,
    transport: new DefaultChatTransport({
      api: "/api/chat",
      // The server holds the history: only the new (or retried) user message goes up.
      prepareSendMessagesRequest: ({ id: chatId, messages: all }) => ({
        body: { chatId, message: all.findLast((message) => message.role === "user"), lang: langStore.getSnapshot() },
      }),
    }),
  });
  chats.set(id, chat);
  return chat;
};

const show = (chat: Chat<UIMessage>) => {
  window.localStorage.setItem(STORAGE_KEY, chat.id);
  // A finished import belongs to the chat it was made in; an open one follows the user.
  const draftId = state.draftId && !state.done.includes(state.draftId) ? state.draftId : null;
  update({ chat, draftId, draftAt: draftId ? chat.messages.length : null });
};

export const newChat = () => show(createChat(newId()));

/** A new chat that begins with this request, sent at once; for dialogs elsewhere in the app. */
export const startChat = (text: string): Chat<UIMessage> => {
  const chat = createChat(newId());
  show(chat);
  void chat.sendMessage({ role: "user", parts: [{ type: "text", text }] });
  return chat;
};

/** Opens a saved chat; false when it could not be loaded. */
export const openChat = async (id: string): Promise<boolean> => {
  const live = chats.get(id);
  if (live) return show(live), true;
  const response = await fetch(`/api/chats/${encodeURIComponent(id)}`).catch(() => null);
  if (!response?.ok) return false;
  const body = (await response.json().catch(() => null)) as { messages?: UIMessage[] } | null;
  if (!body?.messages) return false;
  show(createChat(id, body.messages));
  return true;
};

let starting = false;
/** Returns to the last chat of this browser, or starts an empty one. */
export const startChats = async () => {
  if (state.chat || starting) return;
  starting = true;
  const stored = window.localStorage.getItem(STORAGE_KEY);
  if (!stored || !(await openChat(stored))) newChat();
  starting = false;
};

export const deleteChat = async (id: string): Promise<boolean> => {
  await chats.get(id)?.stop();
  const response = await fetch(`/api/chats/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
  if (!response?.ok && response?.status !== 404) return false;
  chats.delete(id);
  if (state.chat?.id === id) newChat();
  return true;
};

/* ---------- Uploads ---------- */

const pending = new Map<string, File>();
let active: { key: string; xhr: XMLHttpRequest } | null = null;

const patchFile = (key: string, patch: Partial<FileItem>) =>
  update((current) => ({ files: current.files.map((item) => (item.key === key ? { ...item, ...patch } : item)) }));

type Outcome = { upload: UploadedFile } | { error: (typeof UPLOAD_ERRORS)[number] } | null;

/** XMLHttpRequest, because fetch reports no upload progress. Resolves to null when aborted. */
const send = (key: string, original: File): Promise<Outcome> =>
  new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    active = { key, xhr };
    xhr.open("POST", "/api/import/uploads");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) patchFile(key, { percent: Math.round((event.loaded / event.total) * 100) });
    };
    xhr.onabort = () => resolve(null);
    xhr.onerror = () => resolve({ error: "network" });
    xhr.onload = () => {
      let body: { files?: ({ ok: boolean; error?: string } & UploadedFile)[] } | null = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        // Handled below by the status.
      }
      const result = body?.files?.[0];
      if (result?.ok) {
        const { id, name, knownRecipe, parsed, unread } = result;
        return resolve({ upload: { id, name, knownRecipe, parsed, unread } });
      }
      const status = xhr.status === 413 ? "too_large" : xhr.status === 429 ? "rate_limited" : "internal";
      resolve({ error: codeFrom(result ?? body, UPLOAD_ERRORS) ?? status });
    };
    void shrinkPicture(original).then((file) => {
      // Removed while its picture was being redrawn: an unsent request reports no abort.
      if (!pending.has(key)) return resolve(null);
      const form = new FormData();
      form.append("files", file);
      xhr.send(form);
    });
  });

/** One file at a time: parallel first requests of a new visitor would each create a separate user. */
const pump = async () => {
  if (active) return;
  const next = state.files.find((item) => item.status === "waiting");
  if (!next) return;
  patchFile(next.key, { status: "uploading", percent: 0 });
  const outcome = await send(next.key, pending.get(next.key)!);
  active = null;
  if (outcome && "upload" in outcome) {
    pending.delete(next.key);
    patchFile(next.key, { status: "done", upload: outcome.upload });
  } else if (outcome) patchFile(next.key, { status: "error", error: outcome.error });
  void pump();
};

export const addFiles = (files: Iterable<File>) => {
  let overflow = false;
  const added: FileItem[] = [];
  for (const file of files) {
    if (state.files.length + added.length >= MAX_FILES) {
      overflow = true;
      break;
    }
    const key = newId();
    const tooBig = file.size > MAX_FILE_BYTES;
    if (!tooBig) pending.set(key, file);
    added.push({ key, name: file.name, percent: 0, ...(tooBig ? { status: "error", error: "too_big" } : { status: "waiting" }) });
  }
  update((current) => ({ files: [...current.files, ...added], overflow }));
  void pump();
};

export const retryFile = (key: string) => {
  patchFile(key, { status: "waiting", error: undefined });
  void pump();
};

/** Takes a file out before sending; an uploaded one is also deleted on the server. */
export const removeFile = (key: string) => {
  const item = state.files.find((file) => file.key === key);
  update((current) => ({ files: current.files.filter((file) => file.key !== key), overflow: false }));
  pending.delete(key);
  if (active?.key === key) active.xhr.abort();
  if (item?.upload) void fetch(`/api/import/uploads/${encodeURIComponent(item.upload.id)}`, { method: "DELETE" }).catch(() => null);
};

export const adoptUploads = (uploads: readonly UploadedFile[]) =>
  update((current) => ({
    files: [
      ...current.files,
      ...adoptable(current.files, uploads).map(({ id, name, knownRecipe, parsed, unread }) => ({
        key: newId(),
        name,
        status: "done" as const,
        percent: 100,
        upload: { id, name, knownRecipe, parsed, unread },
      })),
    ],
  }));

/** Drops the files that were sent; failed ones leave the tray too. */
export const clearFiles = () => update({ files: [], overflow: false });
