"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n-context";
import { focusComposer } from "./focus";
import { deleteChat, newChat, openChat } from "./store";
import { CloseIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { iconButton, note } from "./styles";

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
  const [menuOpen, setMenuOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);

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
    setMenuOpen(false);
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

  const titleRow = "min-h-10 min-w-0 flex-1 truncate rounded-lg border-0 bg-transparent p-2 text-left text-ui";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Popover
        open={menuOpen}
        onOpenChange={(next) => {
          if (next) return setMenuOpen(true);
          close();
        }}
      >
        <PopoverTrigger asChild>
          <Button ref={toggle} className="rounded-[10px] px-3.5 text-ui">
            {t("chat.list.title")}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="max-h-[380px] w-[min(300px,calc(100vw-32px))] overflow-y-auto p-2">
          {!chats.length && <p className={note}>{t("chat.list.empty")}</p>}
          <ul>
            {chats.map((chat) => {
              const title = chat.title || t("chat.list.untitled");
              return (
                <li key={chat.id} className="flex items-center gap-1.5">
                  {asking === chat.id ? (
                    // Keys: a reused button would not take the focus that `autoFocus` gives a new one.
                    <Fragment key="ask">
                      <span className={titleRow}>{t("chat.list.confirm")}</span>
                      <Button onClick={() => void remove(chat.id)}>{t("chat.list.yes")}</Button>
                      <Button autoFocus onClick={() => (setAsking(null), setKept(chat.id))}>
                        {t("chat.list.no")}
                      </Button>
                    </Fragment>
                  ) : (
                    <Fragment key="row">
                      <button
                        type="button"
                        className={cn(titleRow, "cursor-pointer hover:bg-brand-soft aria-[current]:bg-brand-soft")}
                        aria-current={chat.id === currentId ? "true" : undefined}
                        onClick={() => void open(chat.id)}
                      >
                        {title}
                      </button>
                      <Button className={iconButton} aria-label={t("chat.list.delete", { title })} autoFocus={kept === chat.id} onClick={() => setAsking(chat.id)}>
                        <CloseIcon />
                      </Button>
                    </Fragment>
                  )}
                </li>
              );
            })}
          </ul>
        </PopoverContent>
      </Popover>
      <Button onClick={() => (newChat(), close(), focusComposer())}>{t("chat.list.new")}</Button>
      {failed && (
        <span className="text-ui text-bad" role="alert">
          {t("chat.list.failed")}
        </span>
      )}
    </div>
  );
}
