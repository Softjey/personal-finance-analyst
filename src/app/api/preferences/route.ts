import { z } from "zod";
import { limitByIp } from "@/lib/ai/rate-limit";
import { getUserId, requireSameOrigin, signInRequired } from "@/lib/auth";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { DISPLAY_CURRENCY_SETTING } from "@/lib/dataset";
import { setSetting } from "@/lib/dataset/store";
import { readJson, TOO_LARGE, tooLarge } from "@/lib/http/body";
import { HAS_BUSINESS_SETTING } from "@/lib/settings/business";

const Body = z
  .object({ displayCurrency: z.enum(SUPPORTED_CURRENCIES).optional(), hasBusiness: z.boolean().optional() })
  .refine((body) => body.displayCurrency !== undefined || body.hasBusiness !== undefined);

export async function POST(request: Request) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  const limited = limitByIp(request, "preferences", 60, 10 * 60 * 1000);
  if (limited) return limited;
  const raw = await readJson(request);
  if (raw === TOO_LARGE) return tooLarge();
  const body = Body.safeParse(raw);
  if (!body.success) return Response.json({ error: "invalid_body" }, { status: 400 });
  // Guests keep their preferences too; a visitor without any user has nowhere to keep them.
  const userId = await getUserId();
  if (!userId) return signInRequired();
  const { displayCurrency, hasBusiness } = body.data;
  if (displayCurrency !== undefined) setSetting(userId, DISPLAY_CURRENCY_SETTING, displayCurrency);
  if (hasBusiness !== undefined) setSetting(userId, HAS_BUSINESS_SETTING, hasBusiness);
  return Response.json({ ok: true });
}
