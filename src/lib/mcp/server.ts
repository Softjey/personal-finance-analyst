/** An MCP server for one request: the shared tool registry, limited to the token's scopes. */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListToolsRequestSchema,
  McpError,
  type CallToolResult,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { runTool, toolsFor } from "@/lib/agent/registry";
import type { ToolContext } from "@/lib/agent/types";
import { mcpInstructions, mcpPrompts } from "./guidance";

const failure = (text: string): CallToolResult => ({ isError: true, content: [{ type: "text", text }] });

const callTool = async (ctx: ToolContext, name: string, args: unknown): Promise<CallToolResult> => {
  const tool = toolsFor(ctx).find((item) => item.name === name);
  if (!tool) {
    return failure(
      ctx.scopes.has("full")
        ? "There is no tool with this name."
        : ctx.scopes.has("write")
          ? "There is no such tool in this connection. To delete data or save an import, the user has to reconnect and allow full control."
          : "There is no such tool in this read-only connection. To change data, the user has to reconnect and allow changes."
    );
  }
  const input = tool.input.safeParse(args ?? {});
  if (!input.success) return failure(`Invalid input:\n${z.prettifyError(input.error)}`);
  try {
    // The raw arguments, so that runTool parses them once itself.
    const result = await runTool(ctx, name, args ?? {});
    return { content: [{ type: "text", text: JSON.stringify(result ?? null) }] };
  } catch (error) {
    // Only the tool and the type: messages and stacks may hold financial data.
    console.error("mcp tool failed:", name, error instanceof Error ? error.name : typeof error);
    return failure("The tool failed. Try again, or try a different request.");
  }
};

export const createMcpServer = (ctx: ToolContext): Server => {
  const prompts = mcpPrompts(ctx);
  const server = new Server(
    { name: "personal-finance-analyst", title: "Personal Finance Analyst", version: "1.0.0" },
    { capabilities: { tools: {}, ...(prompts.length ? { prompts: {} } : {}) }, instructions: mcpInstructions(ctx) }
  );

  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: toolsFor(ctx).map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: z.toJSONSchema(tool.input, { io: "input", unrepresentable: "any" }) as { type: "object" },
      annotations: { readOnlyHint: tool.scope === "read", destructiveHint: Boolean(tool.destructive), openWorldHint: false },
    })),
  }));
  server.setRequestHandler(CallToolRequestSchema, ({ params }) => callTool(ctx, params.name, params.arguments));

  if (prompts.length) {
    server.setRequestHandler(ListPromptsRequestSchema, () => ({
      prompts: prompts.map(({ name, description }) => ({ name, description })),
    }));
    server.setRequestHandler(GetPromptRequestSchema, ({ params }) => {
      const prompt = prompts.find((item) => item.name === params.name);
      if (!prompt) throw new McpError(ErrorCode.InvalidParams, "Unknown prompt");
      return { description: prompt.description, messages: [{ role: "user", content: { type: "text", text: prompt.text } }] };
    });
  }
  return server;
};
