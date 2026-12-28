import { headers } from "next/headers";
import { AssistantPage } from "@/components/assistant/assistant-page";
import { DRAFT_ID, MAX_TEXT_CHARS } from "@/components/chat/logic";
import { getUserId } from "@/lib/auth";
import { requireAccountPage } from "@/lib/auth/page";
import { listConnections } from "@/lib/oauth/tokens";
import { baseUrl, chatgptPluginUrl, isPublicUrl, resourceUrl } from "@/lib/oauth/urls";

export default async function Page({ searchParams }: { searchParams: Promise<{ draft?: string | string[]; q?: string | string[] }> }) {
  const { draft, q } = await searchParams;
  const id = typeof draft === "string" && DRAFT_ID.test(draft) ? draft : null;
  // A request written elsewhere in the app, put into the message box and never sent by itself.
  const text = typeof q === "string" ? q.slice(0, MAX_TEXT_CHARS) : "";
  await requireAccountPage(id ? `/chat?draft=${id}` : text ? `/chat?q=${encodeURIComponent(text)}` : "/chat");
  const url = resourceUrl(baseUrl(await headers()));
  const userId = await getUserId();
  return (
    <AssistantPage
      draft={id}
      prefill={text}
      url={url}
      publicUrl={isPublicUrl(url)}
      chatgptPlugin={chatgptPluginUrl()}
      connections={userId ? listConnections(userId) : []}
    />
  );
}
