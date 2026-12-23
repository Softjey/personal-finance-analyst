import { z } from "zod";
import { limitByIp, tooManyRequests } from "@/lib/ai/rate-limit";
import { NewUserLimitError, requireSameOrigin, requireUserId } from "@/lib/auth";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { DISPLAY_CURRENCY_SETTING } from "@/lib/dataset";
import { setSetting } from "@/lib/dataset/store";

const Body = z.object({ displayCurrency: z.enum(SUPPORTED_CURRENCIES) });

export async function POST(request: Request) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  const limited = limitByIp(request, "preferences", 60, 10 * 60 * 1000);
  if (limited) return limited;
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "invalid_body" }, { status: 400 });
  try {
    setSetting(await requireUserId(), DISPLAY_CURRENCY_SETTING, body.data.displayCurrency);
  } catch (error) {
    if (error instanceof NewUserLimitError) return tooManyRequests(error.retryAfterMs);
    throw error;
  }
  return Response.json({ ok: true });
}
