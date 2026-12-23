/** One tool list shared by the built-in chat and MCP, so both have the same abilities. */
import { analyticsTools } from "./tools/analytics";
import { importTools } from "./tools/import";
import { transactionsTools } from "./tools/transactions";
import type { AgentTool, ToolContext } from "./types";

export const agentTools: readonly AgentTool<unknown>[] = [...importTools, ...analyticsTools, ...transactionsTools];

/** The tools this context may use. */
export const toolsFor = (ctx: ToolContext): AgentTool<unknown>[] => agentTools.filter((tool) => ctx.scopes.has(tool.scope));

/** Checks the scope and validates the input before running a tool. */
export const runTool = async (ctx: ToolContext, name: string, rawInput: unknown): Promise<unknown> => {
  const tool = toolsFor(ctx).find((item) => item.name === name);
  if (!tool) throw new Error(`Unknown or forbidden tool: ${name}`);
  return tool.execute(ctx, tool.input.parse(rawInput));
};
