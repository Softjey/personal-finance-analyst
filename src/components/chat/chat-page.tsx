"use client";

import { useChat } from "@ai-sdk/react";
import type { Chat } from "@ai-sdk/react";
import type { UIMessage } from "ai";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ImportReview } from "@/components/import/import-review";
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
import { useFollow } from "./use-follow";
import { focusComposer } from "./focus";
import { Welcome } from "./welcome";

export function ChatPage({ draft }: { draft: string | null }) {
  const { t } = useI18n();
  const { chat } = useChatStore();

  useEffect(() => {
    if (draft) setDraft(draft);
    void startChats();
  }, [draft]);

  if (!chat) return <p className="sub">{t("chat.loading")}</p>;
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
    <section className="chat-prompts" aria-label={t("chat.prompts.title")}>
      <h2>{t("chat.prompts.title")}</h2>
      <div>
        {readyPrompts.map((prompt) => (
          <button key={prompt.id} type="button" disabled={disabled} onClick={() => onAsk(prompt[lang])}>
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
    <div className="chat-notice row">
      <span className="sub">{t("chat.draft.unfinished", { files: draft.files.join(", ") })}</span>
      <button type="button" className="btn" onClick={() => setDraft(draft.id)}>
        {t("chat.draft.open")}
      </button>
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
        <p className="sub negative" role="alert">
          {t(`chat.draft.error.${draftError}`)}
        </p>
      )}
      {draftError === "sign_in_required" && <SignInAgain />}
    </>
  );

  const overlay = dragging && <div className="chat-overlay">{t("chat.drop.overlay")}</div>;

  if (welcome) {
    return (
      <div className="chat">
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
    <div className="chat">
      {overlay}
      <div className="chat-bar">
        <ChatList currentId={chat.id} version={answered} />
        <AllowanceHint allowance={shownAllowance} />
      </div>

      <div className="chat-log">
        {list(messages.slice(0, before))}
        {standalone && renderDraft(standalone)}
        {list(messages.slice(before))}
        {busy && (status === "submitted" || !last?.parts.some((part) => part.type === "text" && part.text)) && (
          <p className="sub chat-thinking">{t("chat.thinking")}</p>
        )}
        {!busy && !standalone && <UnfinishedImport shown={places} />}
        {offerPrompts && messages.length === 0 && !standalone && <PickFiles className="btn primary chat-add">{t("period.add")}</PickFiles>}
        {offerPrompts && <Prompts onAsk={onAsk} disabled={blocked} />}
      </div>

      <p className="sr-only" role="status">
        {busy ? t("chat.thinking") : announcement}
      </p>

      {failure && !noAi && (
        <div className="chat-notice row" role="alert">
          <span>{t(`chat.error.${failure.code}`)}</span>
          {failure.code === "sign_in_required" && <SignInAgain />}
          {failure.code === "too_long" || failure.code === "chat_deleted" ? (
            <button type="button" className="btn" onClick={newChat}>
              {t("chat.list.new")}
            </button>
          ) : (
            !blocked && (
              <button type="button" className="btn" onClick={retry}>
                {t("chat.retry")}
              </button>
            )
          )}
        </div>
      )}
      {!busy && !failure && !blocked && last && (last.role === "user" || stopped === last.id) && (
        <div className="chat-notice row">
          <span className="sub">{t(stopped === last.id ? "chat.stopped" : "chat.unanswered")}</span>
          <button type="button" className="btn" onClick={retry}>
            {t("chat.retry")}
          </button>
        </div>
      )}

      {notice}

      <form
        className="chat-composer"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {behind && (
          <button type="button" className="chip accent chat-jump" onClick={jump}>
            {t("chat.latest")}
          </button>
        )}
        <FileTray noAi={blocked} />
        {text.trim().length > MAX_TEXT_CHARS && (
          <p className="sub negative" role="alert">
            {t("chat.input.too_long", { count: MAX_TEXT_CHARS })}
          </p>
        )}
        {drafting && <p className="sub">{t("chat.files.draft")}</p>}
        <div className="chat-input">
          <PickFiles className="btn chat-icon" label={t("chat.input.attach")}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              <path d="M9 3v12M3 9h12" />
            </svg>
          </PickFiles>
          <textarea
            rows={1}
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
            <button
              type="button"
              className="btn"
              onClick={() => {
                setStopped(chat.messages.at(-1)?.id ?? null);
                void stop();
              }}
            >
              {t("chat.input.stop")}
            </button>
          ) : (
            <button type="submit" className="btn primary" disabled={!canSend}>
              {t("chat.input.send")}
            </button>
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
  if (!done.includes(draftId)) {
    return (
      <div className="chat-draft">
        <ImportReview draftId={draftId} onDone={() => onDone(draftId)} />
      </div>
    );
  }
  return (
    <section className="chat-notice chat-draft">
      <strong role="status">{t("chat.done.title")}</strong>
      <div className="chips">
        <Link href="/" className="btn primary chat-linkbtn">
          {t("chat.done.dashboard")}
        </Link>
      </div>
    </section>
  );
}

