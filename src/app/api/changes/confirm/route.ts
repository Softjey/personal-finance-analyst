import { z } from "zod";
import { takePending } from "@/lib/agent/pending";
import { runTool } from "@/lib/agent/registry";
import { mutate } from "@/lib/dataset/http";
import { requestLang } from "@/lib/i18n/server";
import { ACCESS_LEVELS } from "@/lib/oauth/types";

const Body = z.strictObject({ id: z.uuid() });

/**
 * The person presses "Confirm" under a step the built-in chat proposed. Only here does such a step
 * run, with the call stored when it was proposed; the model has no way to reach this.
 */
export async function POST(request: Request) {
  return mutate(request, Body, async ({ id }, userId) => {
    const pending = takePending(userId, id);
    if (!pending) return { ok: false, error: "expired" };
    const ctx = { userId, source: "chat" as const, scopes: new Set(ACCESS_LEVELS), lang: await requestLang(), confirmed: true };
    const result = (await runTool(ctx, pending.tool, pending.input)) as { ok?: boolean };
    return result.ok === false ? { ok: false, error: "failed" } : {};
  });
}
