/** What the first sign-in screens watch, and where they save the step and the answers. */
import { z } from "zod";
import { limitByIp } from "@/lib/ai/rate-limit";
import { requireAccountId, requireSameOrigin } from "@/lib/auth";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { DISPLAY_CURRENCY_SETTING } from "@/lib/dataset";
import { setSetting } from "@/lib/dataset/store";
import { removeDemo } from "@/lib/demo/load";
import { readJson, TOO_LARGE, tooLarge } from "@/lib/http/body";
import { pendingOnboarding, saveOnboarding } from "@/lib/onboarding/state";
import { PICKS, STEPS } from "@/lib/onboarding/steps";
import { onboardingStatus } from "@/lib/onboarding/status";
import { HAS_BUSINESS_SETTING } from "@/lib/settings/business";

const headers = { "cache-control": "no-store" };

export async function GET() {
  const userId = await requireAccountId();
  if (userId instanceof Response) return userId;
  return Response.json(onboardingStatus(userId), { headers });
}

const Body = z.object({
  step: z.enum([...STEPS, "done"]),
  displayCurrency: z.enum(SUPPORTED_CURRENCIES).optional(),
  hasBusiness: z.boolean().optional(),
  banks: z.array(z.string().max(60)).max(60).optional(),
  assistant: z.enum(PICKS).optional(),
});

export async function POST(request: Request) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  const limited = limitByIp(request, "onboarding", 120, 10 * 60 * 1000);
  if (limited) return limited;
  const userId = await requireAccountId();
  if (userId instanceof Response) return userId;
  const raw = await readJson(request);
  if (raw === TOO_LARGE) return tooLarge();
  const body = Body.safeParse(raw);
  if (!body.success) return Response.json({ error: "invalid_body" }, { status: 400 });
  const saved = pendingOnboarding(userId);
  // Finished once is finished: a tab left open cannot bring the screens back.
  if (!saved) return Response.json({ step: "done" }, { headers });
  const { step, displayCurrency, hasBusiness, banks, assistant } = body.data;
  if (displayCurrency !== undefined) setSetting(userId, DISPLAY_CURRENCY_SETTING, displayCurrency);
  if (hasBusiness !== undefined) setSetting(userId, HAS_BUSINESS_SETTING, hasBusiness);
  // A guest's demo does not follow into the app of a new account.
  if (step === "done") removeDemo(userId);
  saveOnboarding(userId, { step, banks: banks ?? saved.banks, assistant: assistant ?? saved.assistant });
  return Response.json({ step }, { headers });
}
