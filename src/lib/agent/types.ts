import type { Lang } from "@/lib/i18n/types";
import type { Scope } from "@/lib/oauth/types";
import type { z } from "zod";

export interface ToolContext {
  /** Always from the session or token, never from tool input. */
  userId: string;
  source: "chat" | "mcp";
  scopes: ReadonlySet<Scope>;
  lang: Lang;
  /** The person pressed "confirm" in the app for this very call. */
  confirmed?: boolean;
  /** Where this app is reachable, for links given to an external assistant. */
  baseUrl?: string;
}

export interface AgentTool<I> {
  name: string;
  description: string;
  scope: Scope;
  /** It can delete data or take something back. Shown to clients that ask before such steps. */
  destructive?: boolean;
  /**
   * In the built-in chat a call for which this is true is only previewed (`dry_run`), and runs when
   * the person confirms it in the app. Such a tool must support `dry_run`.
   */
  needsConfirmation?: (ctx: ToolContext, input: I) => boolean;
  /** Checks every call. */
  input: z.ZodType<I>;
  /** What clients are told it takes, when the full shape would be too long (see `listing.ts`). */
  listed?: z.ZodType;
  execute(ctx: ToolContext, input: I): Promise<unknown>;
}
