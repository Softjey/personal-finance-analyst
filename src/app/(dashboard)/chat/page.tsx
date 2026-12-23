import { ChatPage } from "@/components/chat/chat-page";
import { DRAFT_ID } from "@/components/chat/logic";

export default async function Page({ searchParams }: { searchParams: Promise<{ draft?: string | string[] }> }) {
  const { draft } = await searchParams;
  return <ChatPage draft={typeof draft === "string" && DRAFT_ID.test(draft) ? draft : null} />;
}
