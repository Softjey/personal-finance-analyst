import type { Lang } from "@/lib/i18n/types";
import type { z } from "zod";

export interface ToolContext {
  /** Always from the session or token, never from tool input. */
  userId: string;
  source: "chat" | "mcp";
  scopes: ReadonlySet<"read" | "write">;
  lang: Lang;
}

export interface AgentTool<I> {
  name: string;
  description: string;
  scope: "read" | "write";
  input: z.ZodType<I>;
  execute(ctx: ToolContext, input: I): Promise<unknown>;
}
