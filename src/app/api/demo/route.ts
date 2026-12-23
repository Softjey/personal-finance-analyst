import { getUserId, requireSameOrigin, requireUserId } from "@/lib/auth";
import { loadDemo, removeDemo } from "@/lib/demo/load";

export async function POST(request: Request) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  loadDemo(await requireUserId());
  return Response.json({ ok: true });
}

export async function DELETE(request: Request) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  const userId = await getUserId();
  if (userId) removeDemo(userId);
  return Response.json({ ok: true });
}
