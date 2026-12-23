import { getUserId, requireSameOrigin } from "@/lib/auth";
import { deleteChat, readChat } from "@/lib/chat/store";

type Params = { params: Promise<{ id: string }> };

const notFound = () => Response.json({ error: "not_found" }, { status: 404 });

export async function GET(_request: Request, { params }: Params) {
  const userId = await getUserId();
  const chat = userId ? readChat(userId, (await params).id) : null;
  return chat ? Response.json(chat, { headers: { "cache-control": "no-store" } }) : notFound();
}

export async function DELETE(request: Request, { params }: Params) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  const userId = await getUserId();
  return userId && deleteChat(userId, (await params).id) ? Response.json({ ok: true }) : notFound();
}
