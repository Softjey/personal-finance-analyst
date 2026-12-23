import { z } from "zod";
import { endSession, getUserId, requireSameOrigin } from "@/lib/auth";
import { eraseAccount } from "@/lib/settings/account";

const Body = z.object({ confirm: z.literal("delete") });

/** Deletes everything of the current user and signs out. */
export async function DELETE(request: Request) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  if (!Body.safeParse(await request.json().catch(() => null)).success) {
    return Response.json({ error: "invalid_body" }, { status: 400 });
  }
  const userId = await getUserId();
  if (userId) eraseAccount(userId);
  await endSession();
  return Response.json({ ok: true });
}
