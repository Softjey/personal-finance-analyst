import { z } from "zod";
import { endSession, getUserId, requireSameOrigin } from "@/lib/auth";
import { eraseAccount } from "@/lib/settings/account";
import { readJson, TOO_LARGE, tooLarge } from "@/lib/http/body";
import { limitWrites } from "@/lib/http/guard";

const Body = z.object({ confirm: z.literal("delete") });

/** Deletes everything of the current user and signs out. */
export async function DELETE(request: Request) {
  const refused = requireSameOrigin(request) ?? limitWrites(request);
  if (refused) return refused;
  const raw = await readJson(request);
  if (raw === TOO_LARGE) return tooLarge();
  if (!Body.safeParse(raw).success) {
    return Response.json({ error: "invalid_body" }, { status: 400 });
  }
  const userId = await getUserId();
  if (userId) eraseAccount(userId);
  await endSession();
  return Response.json({ ok: true });
}
