/** What the assistant is told about this server: the shared agent guidance and the ready questions. */
import { agentInstructions } from "@/lib/agent/instructions";
import { readyPrompts } from "@/lib/agent/prompts";
import type { ToolContext } from "@/lib/agent/types";

export interface McpPrompt {
  name: string;
  description: string;
  /** Sent as the user's message when the prompt is picked. */
  text: string;
}

export const mcpInstructions = (ctx: ToolContext): string =>
  agentInstructions({ lang: ctx.lang, today: new Date().toISOString().slice(0, 10), source: ctx.source });

export const mcpPrompts = (ctx: ToolContext): McpPrompt[] =>
  readyPrompts.map((prompt) => ({ name: prompt.id, description: prompt[ctx.lang], text: prompt[ctx.lang] }));
