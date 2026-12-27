/**
 * Runs a chart's code over its data. The code is untrusted (a model may have written it, having read
 * text from bank statements). It runs in QuickJS inside a worker thread (`lib/sandbox`), which gives it
 * no network, files, DOM, cookies, environment or function of this app: it gets JSON and returns JSON.
 * What it returns is checked against an allowlist (`tree.ts`) before anything shows it.
 */
import { createHash } from "node:crypto";
import { runSandboxed } from "@/lib/sandbox";
import type { ChartDefinition } from "@/lib/dashboard/types";
import { PRELUDE } from "./prelude";
import { ChartError, chartData, type ChartData, type DateRange } from "./query";
import { sanitizeTree, ChartTreeError, type ChartNode } from "./tree";

export const RENDER_LIMITS = { code: 60_000, timeoutMs: 2000, memoryBytes: 48 * 1024 * 1024, cached: 200, minWidth: 240, maxWidth: 1600 };

export interface RenderView {
  width: number;
  locale: string;
}

export const viewOf = (width: number | undefined, locale: string): RenderView => ({
  // Rounded, so that a few pixels of resizing do not run the code again.
  width: Math.round(Math.min(Math.max(width || 640, RENDER_LIMITS.minWidth), RENDER_LIMITS.maxWidth) / 20) * 20,
  locale,
});

const cache: Map<string, ChartNode> = ((globalThis as { __chartCache?: Map<string, ChartNode> }).__chartCache ??= new Map());
// The sandbox refuses a user who queues many runs, so one page's charts take turns here.
const turns: Map<string, Promise<unknown>> = ((globalThis as { __chartTurns?: Map<string, Promise<unknown>> }).__chartTurns ??= new Map());

const inTurn = async <T>(userId: string, work: () => Promise<T>): Promise<T> => {
  const before = turns.get(userId) ?? Promise.resolve();
  const next = before.then(work, work);
  const tail = next.then(
    () => {},
    () => {}
  );
  turns.set(userId, tail);
  try {
    return await next;
  } finally {
    if (turns.get(userId) === tail) turns.delete(userId);
  }
};

export const runChartCode = async (userId: string, code: string, data: ChartData, view: RenderView): Promise<ChartNode> => {
  if (!code.trim() || code.length > RENDER_LIMITS.code) throw new ChartError("code", `The code must be 1 to ${RENDER_LIMITS.code} characters.`);
  const input = { data, view };
  const key = createHash("sha256").update(JSON.stringify([code, input])).digest("base64");
  const known = cache.get(key);
  if (known) return known;
  const result = await inTurn(userId, () =>
    runSandboxed({
      code: `${PRELUDE}${code}`,
      entry: "__chart",
      input,
      timeoutMs: RENDER_LIMITS.timeoutMs,
      memoryBytes: RENDER_LIMITS.memoryBytes,
      owner: `chart:${userId}`,
    })
  );
  if (!result.ok) throw new ChartError("code", result.error);
  let tree: ChartNode;
  try {
    tree = sanitizeTree(result.value);
  } catch (error) {
    if (error instanceof ChartTreeError) throw new ChartError("drawing", error.message);
    throw error;
  }
  cache.set(key, tree);
  if (cache.size > RENDER_LIMITS.cached) cache.delete(cache.keys().next().value!);
  return tree;
};

export interface RenderedChart {
  tree: ChartNode;
  data: ChartData;
}

/** Data and drawing of one definition. Throws `ChartError`, whose message a person or assistant can act on. */
export const renderChart = async (
  userId: string,
  definition: ChartDefinition,
  view: RenderView,
  range?: DateRange
): Promise<RenderedChart> => {
  const data = await chartData(userId, definition.query, range);
  return { data, tree: await runChartCode(userId, definition.code, data, view) };
};
