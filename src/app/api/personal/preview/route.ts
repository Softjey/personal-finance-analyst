import { z } from "zod";
import { mutate } from "@/lib/dataset/http";
import { previewRule } from "@/lib/personal/preview";
import { ruleInputSchema } from "@/lib/personal/schemas";

const body = z.object({
  rule: ruleInputSchema,
  ruleId: z.string().max(64).optional(),
  limit: z.number().int().min(0).max(500).optional(),
  matches: z.boolean().optional(),
});

/** What a rule would change. Saves nothing. */
export async function POST(request: Request) {
  return mutate(request, body, async ({ rule, ...options }, userId) => ({ preview: previewRule(userId, rule, options) }));
}
