/** Building a tool, and the errors a tool answers with instead of failing. */
import { EditError } from "@/lib/dataset/edit";
import { HistoryFullError } from "@/lib/history";
import { PersonalError } from "@/lib/personal";
import { ImportError } from "@/lib/import/service/types";
import { QueryBusyError } from "../query/runner";
import type { AgentTool, ToolContext } from "../types";

/** A mistake of the caller that it can read and correct. */
export class ToolError extends Error {
  constructor(
    readonly code: string,
    hint: string
  ) {
    super(hint);
  }
}

const HINTS: Record<string, string> = {
  demo_data: "Demo data is loaded. Ask the user, then pass clearDemo: true to remove it first.",
  not_found: "Something named does not exist.",
  limit: "The limit of stored items is reached.",
};

export const failureOf = (error: unknown): object | null => {
  if (error instanceof ToolError) return { ok: false, error: error.code, hint: error.message };
  if (error instanceof EditError) return { ok: false, error: error.code, hint: HINTS[error.code] };
  if (error instanceof PersonalError) return { ok: false, error: error.code, hint: error.detail };
  if (error instanceof ImportError) return { ok: false, error: error.code, ...error.details };
  if (error instanceof HistoryFullError) return { ok: false, error: "history_full", hint: error.message };
  if (error instanceof QueryBusyError) return { ok: false, error: "busy", hint: error.message };
  return null;
};

export const tool = <I>({
  run,
  ...meta
}: Omit<AgentTool<I>, "execute"> & { run: (ctx: ToolContext, input: I) => Promise<object> }): AgentTool<unknown> => {
  const built: AgentTool<I> = {
    ...meta,
    execute: async (ctx, input) => {
      try {
        return await run(ctx, input);
      } catch (error) {
        const failure = failureOf(error);
        if (!failure) throw error;
        return failure;
      }
    },
  };
  return built as unknown as AgentTool<unknown>;
};
