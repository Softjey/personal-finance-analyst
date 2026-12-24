import { z } from "zod";
import { clientIp, hashIp } from "@/lib/ai/ip";
import { rateLimit, tooManyRequests } from "@/lib/ai/rate-limit";
import { endSession, findUserByAccessKey, getUserId, requireSameOrigin, startSession } from "@/lib/auth";
import { hasAccessKey, hasContent } from "@/lib/settings/account";
import { readJson, TOO_LARGE, tooLarge } from "@/lib/http/body";

const Body = z.object({ key: z.string().min(1).max(200), confirm: z.boolean().optional() });
const WINDOW_MS = 15 * 60 * 1000;

/** Signs this browser in to the account an access key belongs to. */
export async function POST(request: Request) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  // The same counter as the MCP sign-in form. Without a trusted address there is one for everybody.
  const ip = clientIp(request);
  const limit = rateLimit(ip ? `access-key:${hashIp(ip)}` : "access-key:all", ip ? 10 : 100, WINDOW_MS);
  if (!limit.ok) return tooManyRequests(limit.retryAfterMs);

  const raw = await readJson(request);
  if (raw === TOO_LARGE) return tooLarge();
  const body = Body.safeParse(raw);
  if (!body.success) return Response.json({ error: "invalid_body" }, { status: 400 });
  const userId = findUserByAccessKey(body.data.key);
  if (!userId) return Response.json({ error: "unknown_key" }, { status: 404 });

  const current = await getUserId();
  if (current !== userId) {
    if (current && !body.data.confirm && hasContent(current)) {
      return Response.json({ error: "confirm_switch", hasKey: hasAccessKey(current) }, { status: 409 });
    }
    await endSession();
    await startSession(userId);
  }
  return Response.json({ ok: true });
}
