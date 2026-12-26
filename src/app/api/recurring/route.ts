import { z } from "zod";
import { limitByIp } from "@/lib/ai/rate-limit";
import { getUserId, requireSameOrigin, signInRequired } from "@/lib/auth";
import { getSetting, setSetting } from "@/lib/dataset/store";
import { readJson, TOO_LARGE, tooLarge } from "@/lib/http/body";
import { HIDDEN_REGULAR_LIMIT, HIDDEN_REGULAR_SETTING } from "@/lib/settings/regular";

const Body = z.object({ key: z.string().min(1).max(300), hidden: z.boolean() });

/** "Not a regular payment", and taking that back. */
export async function POST(request: Request) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  const limited = limitByIp(request, "recurring", 120, 10 * 60 * 1000);
  if (limited) return limited;
  const raw = await readJson(request);
  if (raw === TOO_LARGE) return tooLarge();
  const body = Body.safeParse(raw);
  if (!body.success) return Response.json({ error: "invalid_body" }, { status: 400 });
  const userId = await getUserId();
  if (!userId) return signInRequired();
  const { key, hidden } = body.data;
  const others = (getSetting<string[]>(userId, HIDDEN_REGULAR_SETTING) ?? []).filter((item) => item !== key);
  setSetting(userId, HIDDEN_REGULAR_SETTING, hidden ? [...others, key].slice(-HIDDEN_REGULAR_LIMIT) : others);
  return Response.json({ ok: true });
}
