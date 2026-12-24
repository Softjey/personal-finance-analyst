import { z } from "zod";
import { limitByIp, tooManyRequests } from "@/lib/ai/rate-limit";
import { NewUserLimitError, requireSameOrigin, requireUserId } from "@/lib/auth";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { DISPLAY_CURRENCY_SETTING } from "@/lib/dataset";
import { setSetting } from "@/lib/dataset/store";
import { readJson, TOO_LARGE, tooLarge } from "@/lib/http/body";

const Body = z.object({ displayCurrency: z.enum(SUPPORTED_CURRENCIES) });

export async function POST(request: Request) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  const limited = limitByIp(request, "preferences", 60, 10 * 60 * 1000);
  if (limited) return limited;
  const raw = await readJson(request);
  if (raw === TOO_LARGE) return tooLarge();
  const body = Body.safeParse(raw);
  if (!body.success) return Response.json({ error: "invalid_body" }, { status: 400 });
  try {
    setSetting(await requireUserId(), DISPLAY_CURRENCY_SETTING, body.data.displayCurrency);
  } catch (error) {
    if (error instanceof NewUserLimitError) return tooManyRequests(error.retryAfterMs);
    throw error;
  }
  return Response.json({ ok: true });
}
