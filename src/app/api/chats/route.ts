import { getUserId } from "@/lib/auth";
import { listChats } from "@/lib/chat/store";

export async function GET() {
  const userId = await getUserId();
  return Response.json({ chats: userId ? listChats(userId) : [] }, { headers: { "cache-control": "no-store" } });
}
