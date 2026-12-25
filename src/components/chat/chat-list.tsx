"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n-context";
import { focusComposer } from "./focus";
import { deleteChat, newChat, openChat } from "./store";
import { CloseIcon } from "@/components/icons";

interface ChatSummary {
  id: string;
  title?: string | null;
}

export function ChatList({ currentId, version }: { currentId: string; version: number }) {
  const { t } = useI18n();
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [asking, setAsking] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  /** The delete button to focus again after "No": the question had replaced it. */
  const [kept, setKept] = useState<string | null>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  const toggle = useRef<HTMLElement>(null);

  const load = useCallback(async () => {
    const response = await fetch("/api/chats").catch(() => null);
    const body = response?.ok ? await response.json().catch(() => null) : null;
    const list = Array.isArray(body) ? body : body?.chats;
    if (Array.isArray(list)) setChats(list as ChatSummary[]);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set only after the response
    void load();
  }, [load, version, currentId]);

  const close = () => {
    if (menu.current) menu.current.open = false;
    setAsking(null);
    setKept(null);
  };

  const open = async (id: string) => {
    const ok = await openChat(id);
    setFailed(!ok);
    close();
    if (ok) focusComposer();
  };

  const remove = async (id: string) => {
    const ok = await deleteChat(id);
    setFailed(!ok);
    setAsking(null);
    // Deleting the open chat replaces the whole conversation, this list included.
    if (ok && id === currentId) focusComposer();
    else toggle.current?.focus();
    if (ok) await load();
  };

  return (
    <div className="chat-list">
      <details ref={menu} className="menu" onKeyDown={(event) => event.key === "Escape" && (close(), toggle.current?.focus())}>
        <summary ref={toggle}>{t("chat.list.title")}</summary>
        <div className="menu-panel">
          {!chats.length && <p className="sub">{t("chat.list.empty")}</p>}
          <ul>
            {chats.map((chat) => {
              const title = chat.title || t("chat.list.untitled");
              return (
                <li key={chat.id}>
                  {asking === chat.id ? (
                    // Keys: a reused button would not take the focus that `autoFocus` gives a new one.
                    <Fragment key="ask">
                      <span className="chat-list-title">{t("chat.list.confirm")}</span>
                      <button type="button" className="btn" onClick={() => void remove(chat.id)}>
                        {t("chat.list.yes")}
                      </button>
                      <button type="button" className="btn" autoFocus onClick={() => (setAsking(null), setKept(chat.id))}>
                        {t("chat.list.no")}
                      </button>
                    </Fragment>
                  ) : (
                    <Fragment key="row">
                      <button
                        type="button"
                        className="chat-list-title"
                        aria-current={chat.id === currentId ? "true" : undefined}
                        onClick={() => void open(chat.id)}
                      >
                        {title}
                      </button>
                      <button type="button" className="btn chat-icon" aria-label={t("chat.list.delete", { title })} autoFocus={kept === chat.id} onClick={() => setAsking(chat.id)}>
                        <CloseIcon />
                      </button>
                    </Fragment>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </details>
      <button type="button" className="btn" onClick={() => (newChat(), close(), focusComposer())}>
        {t("chat.list.new")}
      </button>
      {failed && (
        <span className="sub negative" role="alert">
          {t("chat.list.failed")}
        </span>
      )}
    </div>
  );
}
