/** The agent tool registry as AI SDK tools. */
import { explainInput, listedSchema } from "@/lib/agent/listing";
import { jsonSchema, tool, type ToolSet } from "ai";
import { z } from "zod";
import { agentTools, runTool } from "@/lib/agent/registry";
import { importTools } from "@/lib/agent/tools/import";
import type { ToolContext } from "@/lib/agent/types";
import { aiConfig } from "@/lib/ai";

export const MAX_RESULT_CHARS = 60_000;

/**
 * These change data that is already stored. They are refused in a turn in which the model reads
 * statement content, which is untrusted text: one that attaches files, or one after any import tool
 * has run. What the user asks about an import belongs in the draft.
 */
const STORED_DATA_WRITES: ReadonlySet<string> = new Set([
  "save_transactions",
  "save",
  "delete",
  "undo_change",
  "save_chart",
  "delete_chart",
  "arrange_dashboard",
]);

/** Every import tool shows the model something taken from a file. */
const READS_STATEMENTS: ReadonlySet<string> = new Set(importTools.map((item) => item.name));

/** A result as it will be stored and replayed: plain JSON of bounded size. */
const compact = (result: unknown): unknown => {
  const json = JSON.stringify(result) ?? "null";
  if (json.length > MAX_RESULT_CHARS) {
    return { ok: false, error: "result_too_large", hint: "Ask for less: a shorter period, filters, or a smaller limit." };
  }
  return JSON.parse(json);
};

/** Without those that only a card's buttons may call. */
const modelTools = agentTools.filter((item) => !item.appOnly);

export const chatTools = (ctx: ToolContext, { filesTurn }: { filesTurn: boolean }): ToolSet => {
  // OpenAI's Responses API makes schemas strict unless told not to, and then the model sends null for
  // fields that are optional here.
  const strict = aiConfig().provider === "openai" ? { strict: false } : {};
  // One set of tools serves one turn.
  let readsStatements = filesTurn;
  return Object.fromEntries(
    modelTools.map((item) => [
      item.name,
      tool({
        description: item.description,
        // The same short schema assistants outside get; the full one still checks the call.
        inputSchema: jsonSchema(listedSchema(item), {
          validate: (value) => {
            const parsed = item.input.safeParse(value);
            return parsed.success
              ? { success: true, value }
              : { success: false, error: new Error(explainInput(parsed.error)) };
          },
        }),
        ...strict,
        execute: async (input: unknown) => {
          readsStatements ||= READS_STATEMENTS.has(item.name);
          if (readsStatements && STORED_DATA_WRITES.has(item.name)) {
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
export const toolsSignature = (): string =>
  JSON.stringify(
    modelTools.map((item) => [item.name, item.description, z.toJSONSchema(item.input, { io: "input", unrepresentable: "any" })])
  );
