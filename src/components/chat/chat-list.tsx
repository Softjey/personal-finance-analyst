"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n-context";
import { deleteChat, newChat, openChat } from "./store";

interface ChatSummary {
  id: string;
  title?: string | null;
}

export function ChatList({ currentId, version }: { currentId: string; version: number }) {
  const { t } = useI18n();
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [asking, setAsking] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const menu = useRef<HTMLDetailsElement>(null);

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
  };

  const open = async (id: string) => {
    setFailed(!(await openChat(id)));
    close();
  };

  const remove = async (id: string) => {
    const ok = await deleteChat(id);
    setFailed(!ok);
    setAsking(null);
    if (ok) await load();
  };

  return (
    <div className="chat-list">
      <details ref={menu} className="menu" onKeyDown={(event) => event.key === "Escape" && close()}>
        <summary>{t("chat.list.title")}</summary>
        <div className="menu-panel">
          {!chats.length && <p className="sub">{t("chat.list.empty")}</p>}
          <ul>
            {chats.map((chat) => {
              const title = chat.title || t("chat.list.untitled");
              return (
                <li key={chat.id}>
                  {asking === chat.id ? (
                    <>
                      <span className="chat-list-title">{t("chat.list.confirm")}</span>
                      <button type="button" className="btn" onClick={() => void remove(chat.id)}>
                        {t("chat.list.yes")}
                      </button>
                      <button type="button" className="btn" onClick={() => setAsking(null)}>
                        {t("chat.list.no")}
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="chat-list-title"
                        aria-current={chat.id === currentId ? "true" : undefined}
                        onClick={() => void open(chat.id)}
                      >
                        {title}
                      </button>
                      <button type="button" className="btn chat-icon" aria-label={t("chat.list.delete", { title })} onClick={() => setAsking(chat.id)}>
                        ✕
                      </button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </details>
      <button type="button" className="btn" onClick={() => (newChat(), close())}>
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
