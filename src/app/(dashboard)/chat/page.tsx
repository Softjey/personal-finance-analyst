import { ChatPage } from "@/components/chat/chat-page";
import { DRAFT_ID } from "@/components/chat/logic";
import { requireAccountPage } from "@/lib/auth/page";

export default async function Page({ searchParams }: { searchParams: Promise<{ draft?: string | string[] }> }) {
  const { draft } = await searchParams;
  const id = typeof draft === "string" && DRAFT_ID.test(draft) ? draft : null;
  await requireAccountPage(id ? `/chat?draft=${id}` : "/chat");
  return <ChatPage draft={id} />;
}
