import { z } from "zod";
import { requireSameOrigin, requireUserId } from "@/lib/auth";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { DISPLAY_CURRENCY_SETTING } from "@/lib/dataset";
import { setSetting } from "@/lib/dataset/store";

const Body = z.object({ displayCurrency: z.enum(SUPPORTED_CURRENCIES) });

export async function POST(request: Request) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "invalid_body" }, { status: 400 });
  setSetting(await requireUserId(), DISPLAY_CURRENCY_SETTING, body.data.displayCurrency);
  return Response.json({ ok: true });
}
