import { ChatPage } from "@/components/chat/chat-page";
import { DRAFT_ID, MAX_TEXT_CHARS } from "@/components/chat/logic";
import { ConnectLink } from "@/components/shell/connect-link";
import { NavHeader } from "@/components/shell/nav-header";
import { requireAccountPage } from "@/lib/auth/page";

export default async function Page({ searchParams }: { searchParams: Promise<{ draft?: string | string[]; q?: string | string[] }> }) {
  const { draft, q } = await searchParams;
  const id = typeof draft === "string" && DRAFT_ID.test(draft) ? draft : null;
  // A request written elsewhere in the app, put into the message box and never sent by itself.
  const text = typeof q === "string" ? q.slice(0, MAX_TEXT_CHARS) : "";
  await requireAccountPage(id ? `/chat?draft=${id}` : text ? `/chat?q=${encodeURIComponent(text)}` : "/chat");
  return (
    <>
      <NavHeader page="chat" actions={<ConnectLink />} />
      <ChatPage draft={id} prefill={text} />
    </>
  );
}
