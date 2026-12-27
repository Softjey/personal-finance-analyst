import { z } from "zod";
import { rateLimit, tooManyRequests } from "@/lib/ai";
import { requireAccountId, requireSameOrigin } from "@/lib/auth";
import { ChartError, chartQuerySchema } from "@/lib/charts/query";
import { RENDER_LIMITS, renderChart, viewOf } from "@/lib/charts/render";
import { getChart } from "@/lib/dashboard/store";
import type { ChartDefinition } from "@/lib/dashboard/types";
import { EditError } from "@/lib/dataset/edit";
import { readJson, TOO_LARGE, tooLarge } from "@/lib/http/body";
import { LANGS } from "@/lib/i18n/detect";

const PER_MINUTE = 120;

/** A saved chart by id, or a definition that is not saved (a preview). */
const body = z.strictObject({
  id: z.string().max(40).optional(),
  definition: z.strictObject({ query: chartQuerySchema, code: z.string().min(1).max(RENDER_LIMITS.code) }).optional(),
  width: z.number().optional(),
  range: z.strictObject({ from: z.iso.date().optional(), to: z.iso.date().optional() }).optional(),
  lang: z.enum(LANGS),
});

/** Draws an own chart for the app: the answer is a checked tree, or why there is none. */
export async function POST(request: Request) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  const userId = await requireAccountId();
  if (userId instanceof Response) return userId;
  const rate = rateLimit(`chart-render:${userId}`, PER_MINUTE, 60_000, { userId });
  if (!rate.ok) return tooManyRequests(rate.retryAfterMs);
  const raw = await readJson(request);
  if (raw === TOO_LARGE) return tooLarge();
  const parsed = body.safeParse(raw);
  if (!parsed.success) return Response.json({ error: "invalid_body" }, { status: 400 });
  const { id, width, range, lang } = parsed.data;
  try {
    const definition = id ? (getChart(userId, id).definition as ChartDefinition) : parsed.data.definition;
    if (!definition) return Response.json({ error: "invalid_body" }, { status: 400 });
    const { tree, data } = await renderChart(userId, definition, viewOf(width, lang), range);
    return Response.json({ ok: true, tree, currency: data.currency }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    // A broken chart is an ordinary state of the page, not a failed request.
    if (error instanceof ChartError) return Response.json({ ok: false, broken: error.message }, { headers: { "cache-control": "no-store" } });
    if (error instanceof EditError) return Response.json({ error: error.code }, { status: 404 });
    console.error("chart render failed:", error instanceof Error ? error.name : typeof error);
    return Response.json({ error: "failed" }, { status: 500 });
  }
}
