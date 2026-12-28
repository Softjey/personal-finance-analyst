"use client";

/** The saved chats, today's apart from older ones: a column beside the chat, or a sheet on a phone. */
import { PlusIcon, XIcon } from "lucide-react";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
import { focusComposer } from "./focus";
import { deleteChat, newChat, openChat } from "./store";
import { note } from "./styles";

interface ChatSummary {
  id: string;
  title?: string | null;
  updatedAt?: number;
}

export function ChatList({ currentId, version, onDone }: { currentId: string; version: number; /** A chat was picked or started. */ onDone?: () => void }) {
  const { t } = useI18n();
  const [chats, setChats] = useState<ChatSummary[] | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  /** The delete button to focus again after "No": the question had replaced it. */
  const [kept, setKept] = useState<string | null>(null);
  const start = useRef<HTMLButtonElement>(null);
  const [today] = useState(() => new Date().setHours(0, 0, 0, 0));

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

  const open = async (id: string) => {
    const ok = await openChat(id);
    setFailed(!ok);
    if (!ok) return;
    onDone?.();
    focusComposer();
  };

  const remove = async (id: string) => {
    const ok = await deleteChat(id);
    setFailed(!ok);
    setAsking(null);
    // Deleting the open chat replaces the whole conversation, this list included.
    if (ok && id === currentId) focusComposer();
    else start.current?.focus();
    if (ok) await load();
  };

  const titleRow = "min-h-10 min-w-0 flex-1 truncate rounded-lg border-0 bg-transparent px-2.5 py-2 text-left text-ui max-md:min-h-11 max-md:text-sm";

  const row = (chat: ChatSummary) => {
    const title = chat.title || t("chat.list.untitled");
    return (
      <li key={chat.id} className="group/chat relative flex items-center gap-1">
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
            <button type="button" className={cn(titleRow, "cursor-pointer hover:bg-muted group-hover/chat:pr-9 group-focus-within/chat:pr-9 pointer-coarse:pr-12 aria-[current]:bg-muted")} aria-current={chat.id === currentId ? "true" : undefined} onClick={() => void open(chat.id)}>
              {title}
            </button>
            <Button
              variant="ghost"
              size="icon"
              className="absolute right-0.5 size-8 flex-none rounded-lg text-muted-foreground pointer-fine:opacity-0 pointer-fine:group-hover/chat:opacity-100 pointer-fine:focus-visible:opacity-100"
              aria-label={t("chat.list.delete", { title })}
              autoFocus={kept === chat.id}
              onClick={() => setAsking(chat.id)}
            >
              <XIcon aria-hidden="true" className="size-3.5" />
            </Button>
          </Fragment>
        )}
      </li>
    );
  };

  const groups = [
    { key: "asst.chats.today", chats: chats?.filter((chat) => (chat.updatedAt ?? 0) >= today) ?? [] },
    { key: "asst.chats.earlier", chats: chats?.filter((chat) => (chat.updatedAt ?? 0) < today) ?? [] },
  ];

  return (
    <nav className="flex flex-col gap-0.5" aria-label={t("chat.list.title")}>
      <Button ref={start} className="min-h-10 flex-none justify-center gap-2 text-ui max-md:min-h-11 max-md:text-sm" onClick={() => (newChat(), onDone?.(), focusComposer())}>
        <PlusIcon aria-hidden="true" className="size-4" />
        {t("chat.list.new")}
      </Button>
      {chats && !chats.length && <p className={cn(note, "px-2.5 pt-3")}>{t("chat.list.empty")}</p>}
      {groups.map(
        (group) =>
          group.chats.length > 0 && (
            <Fragment key={group.key}>
              <h2 className="px-2.5 pt-3 pb-1 text-xs font-normal text-muted-foreground">{t(group.key)}</h2>
              <ul>{group.chats.map(row)}</ul>
            </Fragment>
          )
      )}
      {failed && (
        <p className="px-2.5 pt-2 text-ui text-bad" role="alert">
          {t("chat.list.failed")}
        </p>
      )}
    </nav>
  );
}
