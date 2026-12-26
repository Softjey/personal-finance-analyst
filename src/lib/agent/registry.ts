/**
 * One tool list shared by the built-in chat and MCP, so both have the same abilities. What each tool
 * does is described only in its definition.
 */
import { savePending } from "./pending";
import { analyticsTools } from "./tools/analytics";
import { dataTools } from "./tools/data";
import { importTools } from "./tools/import";
import { writeTools } from "./tools/write";
import type { AgentTool, ToolContext } from "./types";

export const agentTools: readonly AgentTool<unknown>[] = [...dataTools, ...analyticsTools, ...writeTools, ...importTools];

/** The tools this context may use. */
export const toolsFor = (ctx: ToolContext): AgentTool<unknown>[] => agentTools.filter((tool) => ctx.scopes.has(tool.scope));

/** Checks the scope and validates the input before running a tool. */
export const runTool = async (ctx: ToolContext, name: string, rawInput: unknown): Promise<unknown> => {
  const tool = toolsFor(ctx).find((item) => item.name === name);
  if (!tool) throw new Error(`Unknown or forbidden tool: ${name}`);
  const input = tool.input.parse(rawInput);
  const preview = (input as { dry_run?: boolean } | null)?.dry_run === true;
  if (ctx.source === "chat" && !ctx.confirmed && !preview && tool.needsConfirmation?.(ctx, input)) {
    const result = (await tool.execute(ctx, { ...(input as object), dry_run: true })) as { ok?: boolean };
    if (result.ok === false) return result;
    return {
      ...result,
      needs_confirmation: savePending(ctx.userId, name, input),
      note: "Nothing has happened yet. The person has to press Confirm below your message; do not call this again.",
    };
  }
  return tool.execute(ctx, input);
};
