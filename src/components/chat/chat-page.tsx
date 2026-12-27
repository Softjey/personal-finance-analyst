"use client";

import { useChat } from "@ai-sdk/react";
import type { Chat } from "@ai-sdk/react";
import type { UIMessage } from "ai";
import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ImportReview } from "@/components/import/import-review";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { readyPrompts } from "@/lib/agent/prompts";
import { useFinance } from "@/lib/finance-context";
import { useI18n } from "@/lib/i18n-context";
import { AllowanceHint, AllowanceNotice, useAllowance } from "./allowance";
import { ChatList } from "./chat-list";
import { FileTray, PickFiles } from "./files";
import { canSubmit, chatError, codeFrom, DRAFT_ERRORS, draftPlaces, MAX_TEXT_CHARS, needsNoAi, noAiState, plainText } from "./logic";
import { Message } from "./messages";
import { addFiles, clearFiles, discardDraft, finishDraft, newChat, setDraft, setText, startChats, useChatStore } from "./store";
import { SignInAgain } from "./sign-in-again";
import { iconButton, note, notice as noticeBox, noticeRow } from "./styles";
import { useFollow } from "./use-follow";
import { focusComposer } from "./focus";
import { Welcome } from "./welcome";

// The buttons of the chat are a finger high.
const page = "mx-auto flex w-full max-w-[820px] min-w-0 flex-col gap-4 [&_[data-slot=button]]:min-h-10";

export function ChatPage({ draft, prefill = "" }: { draft: string | null; prefill?: string }) {
  const { t } = useI18n();
  const { chat } = useChatStore();

  useEffect(() => {
    if (draft) setDraft(draft);
    void startChats();
  }, [draft]);

  useEffect(() => {
    if (!prefill) return;
    setText(prefill);
    // The address has done its job: a reload must not write the text again.
    window.history.replaceState(null, "", "/chat");
  }, [prefill]);

  if (!chat) return <p className={note}>{t("chat.loading")}</p>;
  return <Conversation key={chat.id} chat={chat} />;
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

function Prompts({ onAsk, disabled }: { onAsk: (text: string) => void; disabled: boolean }) {
  const { t, lang } = useI18n();
  return (
    <section className="flex flex-col gap-2.5" aria-label={t("chat.prompts.title")}>
      <h2 className="text-[15px] font-bold">{t("chat.prompts.title")}</h2>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-2">
        {readyPrompts.map((prompt) => (
          <button
            key={prompt.id}
            type="button"
            className="cursor-pointer rounded-xl border bg-card px-3.5 py-3 text-left text-ui leading-[1.4] hover:border-primary disabled:cursor-default disabled:opacity-55 disabled:hover:border-border"
            disabled={disabled}
            onClick={() => onAsk(prompt[lang])}
          >
            {prompt[lang]}
          </button>
        ))}
      </div>
    </section>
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

function Conversation({ chat }: { chat: Chat<UIMessage> }) {
  const { t } = useI18n();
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

  const submit = async (prompt?: string) => {
    if (busy || drafting) return;
    const message = (prompt ?? text).trim();
    // A ready question goes alone: the files in the tray stay for the user to send.
    const attached = prompt === undefined ? uploads : [];
    if (prompt === undefined && uploading) return;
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
    if (prompt === undefined) {
      setText("");
      clearFiles();
    }
  };

  const retry = () => {
    clearError();
    setStopped(null);
    jump();
    void regenerate();
  };

  const ask = useRef(submit);
  useEffect(() => {
    ask.current = submit;
  });
  const onAsk = useCallback((prompt: string) => void ask.current(prompt), []);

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
  // AI being off or used up matters here only for files that need it and for questions.
  const notice = (
    <>
      <AllowanceNotice allowance={shownAllowance} />
      {draftError && (
        <p className="text-ui text-bad" role="alert">
          {t(`chat.draft.error.${draftError}`)}
        </p>
      )}
      {draftError === "sign_in_required" && <SignInAgain />}
    </>
  );

  const overlay = dragging && (
    <div className="pointer-events-none fixed inset-3 z-60 grid place-items-center rounded-card border-3 border-dashed border-primary bg-brand-soft/92 font-semibold">
      {t("chat.drop.overlay")}
    </div>
  );

  if (welcome) {
    return (
      <div className={page}>
        {overlay}
        <Welcome onSubmit={() => void submit()} pending={drafting} blocked={blocked} notice={notice} />
      </div>
    );
  }

  const canSend = !busy && !drafting && !uploading && canSubmit(text, uploads, Boolean(blocked));
  // Ready questions until the first own question: right after an import, not one more click away.
  const offerPrompts = hasData && !busy && !messages.some((m) => m.role === "user" && !(m.metadata as { uploads?: unknown })?.uploads);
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ChatList currentId={chat.id} version={answered} />
        <AllowanceHint allowance={shownAllowance} />
      </div>

      <div className="flex min-w-0 flex-col gap-[18px]">
        {list(messages.slice(0, before))}
        {standalone && renderDraft(standalone)}
        {list(messages.slice(before))}
        {busy && (status === "submitted" || !last?.parts.some((part) => part.type === "text" && part.text)) && <p className={note}>{t("chat.thinking")}</p>}
        {!busy && !standalone && <UnfinishedImport shown={places} />}
        {offerPrompts && messages.length === 0 && !standalone && (
          <PickFiles variant="default" className="self-start">
            {t("period.add")}
          </PickFiles>
        )}
        {offerPrompts && <Prompts onAsk={onAsk} disabled={blocked} />}
      </div>

      <p className="sr-only" role="status">
        {busy ? t("chat.thinking") : announcement}
      </p>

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

      <form
        // `chat-composer` is where the focus goes back to (focus.ts); on a phone it sits above the navigation.
        className="chat-composer sticky bottom-0 z-20 flex flex-col gap-2 bg-background pt-2 pb-3 max-md:bottom-[62px] max-md:has-[textarea:focus]:bottom-0"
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
        {text.trim().length > MAX_TEXT_CHARS && (
          <p className="text-ui text-bad" role="alert">
            {t("chat.input.too_long", { count: MAX_TEXT_CHARS })}
          </p>
        )}
        {drafting && <p className={note}>{t("chat.files.draft")}</p>}
        <div className="flex items-end gap-2">
          <PickFiles className={iconButton} label={t("chat.input.attach")}>
            <PlusIcon aria-hidden="true" className="size-[18px]" />
          </PickFiles>
          <Textarea
            rows={1}
            // 16px keeps iOS from zooming the page on focus.
            className="field-sizing-content max-h-40 min-h-11 flex-1 resize-none px-3 py-2.5 text-base leading-[1.4]"
            value={text}
            aria-label={t("chat.input.label")}
            placeholder={t("chat.input.placeholder")}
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
              onClick={() => {
                setStopped(chat.messages.at(-1)?.id ?? null);
                void stop();
              }}
            >
              {t("chat.input.stop")}
            </Button>
          ) : (
            <Button type="submit" variant="default" disabled={!canSend}>
              {t("chat.input.send")}
            </Button>
          )}
        </div>
      </form>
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
