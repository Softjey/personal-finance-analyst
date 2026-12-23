import { cookies } from "next/headers";
import { limitByIp, tooManyRequests } from "@/lib/ai/rate-limit";
import { NewUserLimitError, requireSameOrigin, requireUserId, SESSION_COOKIE } from "@/lib/auth";
import { replaceAccessKey } from "@/lib/settings/account";

/** Creates or replaces the access key. The only time it is ever readable. */
export async function POST(request: Request) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  const limited = limitByIp(request, "new-key", 20, 60 * 60 * 1000);
  if (limited) return limited;
  try {
    const userId = await requireUserId();
    const key = replaceAccessKey(userId, (await cookies()).get(SESSION_COOKIE)?.value ?? "");
    return Response.json({ key }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof NewUserLimitError) return tooManyRequests(error.retryAfterMs);
    throw error;
  }
}
