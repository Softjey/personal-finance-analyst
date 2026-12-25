import { limitByIp, tooManyRequests } from "@/lib/ai/rate-limit";
import { ensureGuestId, getUserId, NewUserLimitError, requireSameOrigin } from "@/lib/auth";
import { loadDemo, removeDemo } from "@/lib/demo/load";
import { diskFull, diskLow, limitWrites } from "@/lib/http/guard";
import { hasRealAccounts } from "@/lib/settings/account";

export async function POST(request: Request) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  const limited = limitByIp(request, "demo", 30, 10 * 60 * 1000);
  if (limited) return limited;
  if (diskLow()) return diskFull();
  try {
    // Made-up money never goes next to the visitor's own.
    const known = await getUserId();
    if (known && hasRealAccounts(known)) return Response.json({ error: "has_data" }, { status: 409 });
    loadDemo(await ensureGuestId());
  } catch (error) {
    if (error instanceof NewUserLimitError) return tooManyRequests(error.retryAfterMs);
    throw error;
  }
  return Response.json({ ok: true });
}

export async function DELETE(request: Request) {
  const refused = requireSameOrigin(request) ?? limitWrites(request);
  if (refused) return refused;
  const userId = await getUserId();
  if (userId) removeDemo(userId);
  return Response.json({ ok: true });
}
