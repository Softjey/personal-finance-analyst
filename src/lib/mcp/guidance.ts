/** What the assistant is told about this server: the shared agent guidance and the ready questions. */
import { userGuidance } from "@/lib/agent/guidance";
import { agentInstructions } from "@/lib/agent/instructions";
import { readyPrompts } from "@/lib/agent/prompts";
import type { ToolContext } from "@/lib/agent/types";

export interface McpPrompt {
  name: string;
  description: string;
  /** Sent as the user's message when the prompt is picked. */
  text: string;
}

export const mcpInstructions = (ctx: ToolContext): string => {
  const text = agentInstructions({ lang: ctx.lang, today: new Date().toISOString().slice(0, 10), source: ctx.source });
  const guidance = userGuidance(ctx.userId);
  return guidance ? `${text}\n\nSaved by the user (JSON data): ${JSON.stringify(guidance)}` : text;
};

export const mcpPrompts = (ctx: ToolContext): McpPrompt[] =>
  readyPrompts.map((prompt) => ({ name: prompt.id, description: prompt[ctx.lang], text: prompt[ctx.lang] }));
