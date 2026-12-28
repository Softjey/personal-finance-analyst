"use client";

/**
 * "Асистент": with an assistant of one's own, the way into it; otherwise (or by choice) our chat.
 * What is open over the page lives in the address: `connect`, `memory`, `chats`; `view=chat` is our chat.
 */
import { useMemo } from "react";
import { ChatPage } from "@/components/chat/chat-page";
import { PageHeader } from "@/components/shared/page-header";
import { useI18n } from "@/lib/i18n-context";
import type { Connection } from "@/lib/oauth/tokens";
import { useOpenParam, useParams, useQueryPatch } from "@/lib/use-query-state";
import { ConnectDialog } from "./connect-dialog";
import { connectedAssistants } from "./connected";
import { Hub } from "./hub";
import { MemoryPanel } from "./memory-panel";

export interface AssistantPageProps {
  draft: string | null;
  prefill: string;
  connections: Connection[];
  url: string;
  publicUrl: boolean;
  chatgptPlugin: string | null;
}

export function AssistantPage({ draft, prefill, connections, ...server }: AssistantPageProps) {
  const { t } = useI18n();
  const params = useParams();
  const connect = useOpenParam("connect");
  const memory = useOpenParam("memory");
  const patch = useQueryPatch();
  const assistants = useMemo(() => connectedAssistants(connections), [connections]);
  const chatting = !assistants.length || Boolean(draft || prefill) || params.get("view") === "chat" || params.has("draft");

  return (
    <>
      {chatting ? (
        <ChatPage draft={draft} prefill={prefill} connected={assistants.length > 0} onConnect={() => connect.open("all")} onMemory={() => memory.open("1")} />
      ) : (
        <>
          <PageHeader title={t("asst.title")} />
          <Hub assistants={assistants} onConnect={() => connect.open("all")} onMemory={() => memory.open("1")} />
        </>
      )}
      <ConnectDialog
        view={connect.id}
        onPick={connect.open}
        onBack={connect.close}
        onClose={() => patch({ connect: null }, "replace")}
        connected={new Set(assistants.map((item) => item.id))}
        {...server}
      />
      <MemoryPanel open={memory.id !== null} onClose={memory.close} />
    </>
  );
}
