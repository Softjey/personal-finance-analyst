"use client";

import { useChat } from "@ai-sdk/react";
import type { Chat } from "@ai-sdk/react";
import type { UIMessage } from "ai";
import { ArrowUpIcon, BrainIcon, HistoryIcon, PaperclipIcon, PlusIcon, SquareIcon } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Recommend } from "@/components/assistant/recommend";
import { ImportReview } from "@/components/import/import-review";
import { ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useFinance } from "@/lib/finance-context";
import { LANG_LOCALE } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { useOpenParam } from "@/lib/use-query-state";
import { AllowanceHint, ChatLimit, useAllowance } from "./allowance";
import { ChatList } from "./chat-list";
import { FileTray, PickFiles } from "./files";
import { canSubmit, chatError, codeFrom, DRAFT_ERRORS, draftPlaces, MAX_TEXT_CHARS, needsNoAi, noAiState, plainText } from "./logic";
import { Message } from "./messages";
import { addFiles, clearFiles, discardDraft, finishDraft, newChat, setDraft, setText, startChats, useChatStore } from "./store";
import { SignInAgain } from "./sign-in-again";
import { note, notice as noticeBox, noticeRow } from "./styles";
import { useFollow } from "./use-follow";
import { focusComposer } from "./focus";
import { Welcome } from "./welcome";

// The buttons of the chat are a finger high.
const page = "flex min-w-0 flex-1 gap-6 [&_[data-slot=button]]:min-h-10";
const column = "mx-auto w-full max-w-[640px] min-w-0";
const tool = "size-10 flex-none rounded-[10px] text-muted-foreground";

interface ChatPageProps {
  draft: string | null;
  prefill?: string;
  /** Has an assistant of their own, so ours is not argued against. */
  connected: boolean;
  onConnect: () => void;
  onMemory: () => void;
}

export function ChatPage({ draft, prefill = "", ...props }: ChatPageProps) {
  const { t } = useI18n();
  const { chat } = useChatStore();

  useEffect(() => {
    if (draft) setDraft(draft);
    if (prefill) {
      setText(prefill);
      // Once: a reload must not overwrite what the person has typed since.
      window.history.replaceState(null, "", draft ? `/chat?view=chat&draft=${draft}` : "/chat?view=chat");
      focusComposer();
    }
    void startChats();
  }, [draft, prefill]);

  if (!chat) return <p className={note}>{t("chat.loading")}</p>;
  return <Conversation key={chat.id} chat={chat} {...props} />;
}

/** Drop files anywhere on the page. Without this the browser would open a dropped file. */
const useFileDrop = () => {
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    let depth = 0;
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files");
    const enter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth += 1;
      setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (hasFiles(event) && --depth <= 0) setDragging(false);
    };
    const over = (event: DragEvent) => hasFiles(event) && event.preventDefault();
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setDragging(false);
      addFiles(Array.from(event.dataTransfer!.files));
    };
    const listeners = { dragenter: enter, dragleave: leave, dragover: over, drop } as const;
    for (const [name, listener] of Object.entries(listeners)) window.addEventListener(name, listener as EventListener);
    return () => {
      for (const [name, listener] of Object.entries(listeners)) window.removeEventListener(name, listener as EventListener);
    };
  }, []);
  return dragging;
};

/** Three things to try in an empty chat. They only fill the message box. */
function Chips({ disabled }: { disabled: boolean }) {
  const { t, lang } = useI18n();
  const [months] = useState(() => {
    const now = new Date();
    return [0, 1].map((back) => new Date(now.getFullYear(), now.getMonth() - back, 1));
  });
  const [month, previous] = months.map((date) => new Intl.DateTimeFormat(LANG_LOCALE[lang], { month: "long" }).format(date));
  const chip = "min-h-7! h-auto rounded-full px-2.5 py-1 text-left text-xs font-medium whitespace-normal";
  const fill = (key: string) => {
    setText(t(key, { month, previous }));
    focusComposer();
  };
  return (
    <div className="mt-auto flex flex-wrap gap-1">
      {["asst.chip.recategorize", "asst.chip.compare"].map((key) => (
        <Button key={key} className={chip} disabled={disabled} onClick={() => fill(key)}>
          {t(key, { month, previous })}
        </Button>
      ))}
      <span onClickCapture={() => setText(t("asst.chip.import"))}>
        <PickFiles className={chip}>{t("asst.chip.import")}</PickFiles>
      </span>
    </div>
  );
}

/** The heading of our chat; on a phone it holds what the column and the buttons hold elsewhere. */
function ChatHeader({ onHistory, onMemory }: { onHistory: () => void; onMemory: () => void }) {
  const { t } = useI18n();
  return (
    <header className="flex flex-none items-center gap-1 md:gap-3">
      <h1 className="min-w-0 flex-1 text-2xl font-semibold">
        {t("asst.title")} <span className="text-ui font-medium text-muted-foreground max-md:block max-md:text-xs">{t("asst.basic")}</span>
      </h1>
      <Button variant="ghost" size="icon" className="size-11 md:hidden" aria-label={t("asst.chats")} onClick={onHistory}>
        <HistoryIcon aria-hidden="true" className="size-5" />
      </Button>
      <Button variant="ghost" size="icon" className="size-11 md:hidden" aria-label={t("chat.list.new")} onClick={() => (newChat(), focusComposer())}>
        <PlusIcon aria-hidden="true" className="size-5" />
      </Button>
      <Button className="gap-2 text-ui max-md:size-11 max-md:border-0 max-md:p-0" aria-label={t("asst.memory")} onClick={onMemory}>
        <BrainIcon aria-hidden="true" className="size-4 max-md:size-5" />
        <span className="max-md:hidden">{t("asst.memory")}</span>
      </Button>
    </header>
  );
}

/** An open import that is not on screen, so a reload or a closed tab does not lose it. */
function UnfinishedImport({ shown }: { shown: ReadonlyMap<string, unknown> }) {
  const { t } = useI18n();
  const [drafts, setFound] = useState<{ id: string; files: string[] }[]>([]);
  const { done, discarded } = useChatStore();
  useEffect(() => {
    void fetch("/api/import/drafts")
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { drafts?: { id: string; files: string[] }[] } | null) => setFound(body?.drafts ?? []))
      .catch(() => null);
  }, []);
  const draft = drafts.find(({ id }) => !shown.has(id) && !done.includes(id) && !discarded.includes(id));
  if (!draft) return null;
  return (
    <div className={noticeRow}>
      <span className={note}>{t("chat.draft.unfinished", { files: draft.files.join(", ") })}</span>
      <Button onClick={() => setDraft(draft.id)}>{t("chat.draft.open")}</Button>
    </div>
  );
}

function Conversation({ chat, connected, onConnect, onMemory }: { chat: Chat<UIMessage> } & Omit<ChatPageProps, "draft" | "prefill">) {
  const { t } = useI18n();
  const chats = useOpenParam("chats");
  const hasData = useFinance().allAccounts.length > 0;
  const { files, text, draftId, draftAt, done, discarded } = useChatStore();
  const { messages, status, error, sendMessage, stop, regenerate, clearError } = useChat({ chat, experimental_throttle: 50 });
  const { allowance, refresh } = useAllowance();
  const [drafting, setDrafting] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [stopped, setStopped] = useState<string | null>(null);
  const [answered, setAnswered] = useState(0);
  const dragging = useFileDrop();

  const busy = status === "submitted" || status === "streaming";
  const blocked = allowance?.available === false;
  const uploading = files.some((file) => file.status === "waiting" || file.status === "uploading");
  const uploads = files.flatMap((file) => (file.upload ? [file.upload] : []));
  // A review belongs below the finished answer: opened earlier it would sit in the middle of it,
  // and show the draft from before the later steps changed it.
  const places = useMemo(() => draftPlaces(busy ? messages.slice(0, -1) : messages), [messages, busy]);
  const last = messages.at(-1);
  const { behind, jump } = useFollow(messages, messages.length > 0);
  const failure = error ? chatError(error) : null;
  // "No AI" failures are explained by the same notice as a known empty allowance, with a way on.
  const noAi = noAiState(failure, allowance?.resetsAt ?? null);
  const shownAllowance = noAi && !blocked ? noAi : allowance;

  // Counts finished answers: the chat list and the allowance are read again after each.
  const [wasBusy, setWasBusy] = useState(busy);
  if (wasBusy !== busy) {
    setWasBusy(busy);
    if (!busy) setAnswered(answered + 1);
  }
  useEffect(() => {
    if (answered) void refresh();
  }, [answered, refresh]);
  // Screen readers get the answer once, when it is complete, instead of every streamed piece.
  const announcement =
    answered && !busy && last?.role === "assistant"
      ? plainText(last.parts.map((part) => (part.type === "text" ? part.text : "")).join(" "))
      : "";

  const submit = async () => {
    if (busy || drafting || uploading) return;
    const message = text.trim();
    const attached = uploads;
    if (!canSubmit(message, attached, Boolean(blocked))) return;
    setDraftError(null);

    if ((!message || blocked) && needsNoAi(attached)) {
      setDrafting(true);
      const response = await fetch("/api/import/drafts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ uploadIds: attached.map((upload) => upload.id) }),
      }).catch(() => null);
      const body = (await response?.json().catch(() => null)) as { id?: string; error?: string } | null;
      setDrafting(false);
      if (response?.ok && body?.id) {
        clearFiles();
        setDraft(body.id);
        return;
      }
      const code = codeFrom(body, DRAFT_ERRORS) ?? (response ? "internal" : "network");
      if (code !== "needs_parser") return setDraftError(code);
    }
    if (blocked) return;

    focusComposer();
    jump();
    void sendMessage({
      role: "user",
      parts: message ? [{ type: "text", text: message }] : [],
      ...(attached.length ? { metadata: { uploads: attached.map(({ id, name }) => ({ id, name })) } } : {}),
    });
    setText("");
    clearFiles();
  };

  const retry = () => {
    clearError();
    setStopped(null);
    jump();
    void regenerate();
  };

  /** The review reports both confirming and discarding; only the server knows which it was. */
  const onReviewDone = useCallback(async (id: string) => {
    const response = await fetch(`/api/import/drafts/${encodeURIComponent(id)}?limit=1`).catch(() => null);
    if (response?.status === 404 || response?.status === 401) discardDraft(id);
    else finishDraft(id);
  }, []);

  const renderDraft = useCallback(
    (id: string) => <DraftSlot key={id} draftId={id} onDone={onReviewDone} />,
    [onReviewDone]
  );

  const standalone = draftId && !places.has(draftId) && !discarded.includes(draftId) ? draftId : null;
  const welcome = !hasData && !messages.length && !standalone && !done.length;
  const notice = draftError && (
    <>
      <p className="text-ui text-bad" role="alert">
        {t(`chat.draft.error.${draftError}`)}
      </p>
      {draftError === "sign_in_required" && <SignInAgain />}
    </>
  );
  const limit = shownAllowance && !shownAllowance.available ? shownAllowance : null;

  const overlay = dragging && (
    <div className="pointer-events-none fixed inset-3 z-60 grid place-items-center rounded-card border-3 border-dashed border-primary bg-brand-soft/92 font-semibold">
      {t("chat.drop.overlay")}
    </div>
  );

  const header = <ChatHeader onHistory={() => chats.open("1")} onMemory={onMemory} />;
  const sheet = (
    <ResponsiveDialog title={t("asst.chats")} open={chats.id !== null} onOpenChange={(open) => !open && chats.close()}>
      <ChatList currentId={chat.id} version={answered} onDone={chats.close} />
    </ResponsiveDialog>
  );
  const side = (
    <aside className="sticky top-4 max-h-[calc(100dvh-2rem)] w-[220px] flex-none self-start overflow-y-auto border-r pr-2 max-md:hidden">
      <ChatList currentId={chat.id} version={answered} />
    </aside>
  );

  if (welcome) {
    return (
      <div className={page}>
        {overlay}
        {side}
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {header}
          <div className={`${column} flex flex-col gap-4`}>
            {!connected && !limit && <Recommend onConnect={onConnect} />}
            <Welcome onSubmit={() => void submit()} pending={drafting} blocked={blocked} notice={limit ? <ChatLimit allowance={limit} onConnect={onConnect} /> : notice} />
          </div>
        </div>
        {sheet}
      </div>
    );
  }
  const canSend = !busy && !drafting && !uploading && canSubmit(text, uploads, Boolean(blocked));
  const before = standalone ? Math.min(draftAt ?? messages.length, messages.length) : messages.length;
  const list = (slice: UIMessage[]) =>
    slice.map((message) => (
      <Message
        key={message.id}
        message={message}
        live={busy && message === last}
        drafts={[...places]
          .filter(([, call]) => message.parts.some((part) => (part as { toolCallId?: string }).toolCallId === call))
          .map(([id]) => id)
          .join(",")}
        renderDraft={renderDraft}
      />
    ));

  return (
    <div className={page}>
      {overlay}
      {side}
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {header}
        <div className={`${column} flex flex-1 flex-col gap-[18px]`}>
          {!connected && !limit && <Recommend onConnect={onConnect} />}
          {list(messages.slice(0, before))}
          {standalone && renderDraft(standalone)}
          {list(messages.slice(before))}
          {busy && (status === "submitted" || !last?.parts.some((part) => part.type === "text" && part.text)) && <p className={note}>{t("chat.thinking")}</p>}
          {!busy && !standalone && <UnfinishedImport shown={places} />}
          {!messages.length && !standalone && !blocked && <Chips disabled={busy} />}
        </div>

        <p className="sr-only" role="status">
          {busy ? t("chat.thinking") : announcement}
        </p>

        <div className={`${column} flex flex-col gap-3 empty:hidden`}>
          {failure && !noAi && (
            <div className={noticeRow} role="alert">
              <span>{t(`chat.error.${failure.code}`)}</span>
              {failure.code === "sign_in_required" && <SignInAgain />}
              {failure.code === "too_long" || failure.code === "chat_deleted" ? (
                <Button onClick={newChat}>{t("chat.list.new")}</Button>
              ) : (
                !blocked && <Button onClick={retry}>{t("chat.retry")}</Button>
              )}
            </div>
          )}
          {!busy && !failure && !blocked && last && (last.role === "user" || stopped === last.id) && (
            <div className={noticeRow}>
              <span className={note}>{t(stopped === last.id ? "chat.stopped" : "chat.unanswered")}</span>
              <Button onClick={retry}>{t("chat.retry")}</Button>
            </div>
          )}
          {notice}
        </div>

        <form
          // `chat-composer` is where the focus goes back to (focus.ts); on a phone it sits above the navigation.
          className={`chat-composer ${column} sticky bottom-0 z-20 flex flex-col gap-1 bg-background pt-1 pb-2 max-md:bottom-[calc(60px+max(0.75rem,env(safe-area-inset-bottom)))] max-md:has-[textarea:focus]:bottom-0`}
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {behind && (
            <Button
              variant="accent"
              size="chip"
              className="absolute bottom-full left-1/2 -translate-x-1/2 whitespace-nowrap shadow-[0_4px_12px_rgba(15,23,42,0.14)] max-md:min-h-9"
              onClick={jump}
            >
              {t("chat.latest")}
            </Button>
          )}
          <FileTray noAi={blocked} />
          {drafting && <p className={note}>{t("chat.files.draft")}</p>}
          {limit ? (
            // Without AI there is no one to write to, but a statement of a known layout still imports.
            <ChatLimit allowance={limit} onConnect={onConnect}>
              <div className="flex flex-wrap justify-center gap-2">
                <PickFiles className="border-white/40 bg-transparent text-white hover:bg-white/10 hover:text-white">{t("chat.input.attach")}</PickFiles>
                {files.length > 0 && (
                  <Button type="submit" className="border-0 bg-white text-[#0f3d38] hover:bg-white/90 hover:text-[#0f3d38]" disabled={!canSend}>
                    {t("chat.files.continue")}
                  </Button>
                )}
              </div>
            </ChatLimit>
          ) : (
            <>
              {text.trim().length > MAX_TEXT_CHARS && (
                <p className="text-ui text-bad" role="alert">
                  {t("chat.input.too_long", { count: MAX_TEXT_CHARS })}
                </p>
              )}
              <div className="flex items-end gap-2 rounded-2xl border bg-card p-2 focus-within:border-primary">
                <PickFiles variant="ghost" className={tool} label={t("chat.input.attach")}>
                  <PaperclipIcon aria-hidden="true" className="size-[18px]" />
                </PickFiles>
                <Textarea
                  rows={1}
                  // 16px keeps iOS from zooming the page on focus.
                  className="field-sizing-content max-h-40 min-h-10 min-w-0 flex-1 resize-none border-0 bg-transparent px-0 py-2 text-base leading-[1.5] shadow-none focus-visible:ring-0 focus-visible:outline-none md:text-sm"
                  value={text}
                  aria-label={t("chat.input.label")}
                  placeholder={t("asst.input")}
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={(event) => {
                    // On a phone Enter makes a new line; the button sends.
                    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                    if (window.matchMedia("(pointer: coarse)").matches) return;
                    event.preventDefault();
                    void submit();
                  }}
                />
                {busy ? (
                  <Button
                    size="icon"
                    className={tool}
                    aria-label={t("chat.input.stop")}
                    onClick={() => {
                      setStopped(chat.messages.at(-1)?.id ?? null);
                      void stop();
                    }}
                  >
                    <SquareIcon aria-hidden="true" className="size-3.5 fill-current" />
                  </Button>
                ) : (
                  <Button type="submit" size="icon" variant="default" className="size-10 flex-none rounded-[10px]" aria-label={t("chat.input.send")} disabled={!canSend}>
                    <ArrowUpIcon aria-hidden="true" className="size-[18px]" />
                  </Button>
                )}
              </div>
              <AllowanceHint allowance={shownAllowance} />
            </>
          )}
        </form>
      </div>
      {sheet}
    </div>
  );
}

function DraftSlot({ draftId, onDone }: { draftId: string; onDone: (id: string) => void }) {
  const { t } = useI18n();
  const { done, discarded } = useChatStore();
  if (discarded.includes(draftId)) return null;
  // `chat-draft` is what the page scrolls to (use-follow.ts).
  if (!done.includes(draftId)) {
    return (
      <div className="chat-draft">
        <ImportReview draftId={draftId} onDone={() => onDone(draftId)} />
      </div>
    );
  }
  return (
    <section className={`chat-draft ${noticeBox}`}>
      <strong role="status">{t("chat.done.title")}</strong>
      <Button asChild variant="default" className="self-start">
        <Link href="/">{t("chat.done.dashboard")}</Link>
      </Button>
    </section>
  );
}
