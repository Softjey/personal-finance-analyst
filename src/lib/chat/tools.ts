/** The agent tool registry as AI SDK tools. */
import { tool, type ToolSet } from "ai";
import { z } from "zod";
import { runTool, toolsFor } from "@/lib/agent/registry";
import type { ToolContext } from "@/lib/agent/types";
import { aiConfig } from "@/lib/ai";

export const MAX_RESULT_CHARS = 60_000;

/**
 * These change data that is already stored. A message with files is when untrusted text is read, and
 * what it asks about the import belongs in the draft, so they are refused for that turn.
 */
const STORED_DATA_WRITES: ReadonlySet<string> = new Set(["set_categories", "mark_internal_transfers", "add_planned_transactions"]);

/** A result as it will be stored and replayed: plain JSON of bounded size. */
const compact = (result: unknown): unknown => {
  const json = JSON.stringify(result) ?? "null";
  if (json.length > MAX_RESULT_CHARS) {
    return { ok: false, error: "result_too_large", hint: "Ask for less: a shorter period, filters, or a smaller limit." };
  }
  return JSON.parse(json);
};

export const chatTools = (ctx: ToolContext, { filesTurn }: { filesTurn: boolean }): ToolSet => {
  // OpenAI's Responses API makes schemas strict unless told not to, and then the model sends null for
  // fields that are optional here.
  const strict = aiConfig().provider === "openai" ? { strict: false } : {};
  return Object.fromEntries(
    toolsFor(ctx).map((item) => [
      item.name,
      tool({
        description: item.description,
        inputSchema: item.input,
        ...strict,
        execute: async (input: unknown) => {
          if (filesTurn && STORED_DATA_WRITES.has(item.name)) {
            return {
              ok: false,
              error: "not_during_import",
              hint: "This changes saved data. Put import changes in the draft, or ask the user to request it in a separate message.",
            };
          }
          return compact(await runTool(ctx, item.name, input));
        },
      }),
    ])
  );
};

/** Changes when the tools do, e.g. after an update of the app: earlier thinking is then not replayed. */
export const toolsSignature = (ctx: ToolContext): string =>
  JSON.stringify(
    toolsFor(ctx).map((item) => [item.name, item.description, z.toJSONSchema(item.input, { io: "input", unrepresentable: "any" })])
  );
