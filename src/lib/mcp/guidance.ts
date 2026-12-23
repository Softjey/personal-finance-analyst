/**
 * The one place to plug in what the assistant is told about this server:
 * `agentInstructions()` for `mcpInstructions` and the ready-made prompts for `mcpPrompts`.
 */
import type { ToolContext } from "@/lib/agent/types";

export interface McpPrompt {
  name: string;
  description: string;
  /** Sent as the user's message when the prompt is picked. */
  text: string;
}

export const mcpInstructions = (ctx: ToolContext): string =>
  `Personal finance data of one user. Use the tools for every figure and say which period and currency it covers. ` +
  `Today is ${new Date().toISOString().slice(0, 10)}. Answer in ${ctx.lang === "uk" ? "Ukrainian" : "English"} unless the user writes in another language.`;

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const mcpPrompts = (ctx: ToolContext): McpPrompt[] => [];
