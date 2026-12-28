/** An MCP server for one request: the shared tool registry, and the MCP apps (chart, import card). */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
  ListToolsRequestSchema,
  McpError,
  type CallToolResult,
} from "@modelcontextprotocol/sdk/types.js";
import { explainInput, listedSchema } from "@/lib/agent/listing";
import { agentTools, runTool } from "@/lib/agent/registry";
import type { ToolContext } from "@/lib/agent/types";
import { mcpInstructions, mcpPrompts } from "./guidance";
import { apps, toolMeta } from "./ui";

const failure = (text: string): CallToolResult => ({ isError: true, content: [{ type: "text", text }] });

const callTool = async (ctx: ToolContext, name: string, args: unknown): Promise<CallToolResult> => {
  const tool = agentTools.find((item) => item.name === name);
  if (!tool) return failure("There is no tool with this name.");
  const input = tool.input.safeParse(args ?? {});
  if (!input.success) return failure(`Invalid input:\n${explainInput(input.error)}`);
  try {
    // The raw arguments, so that runTool parses them once itself.
    const result = await runTool(ctx, name, args ?? {});
    const content: CallToolResult["content"] = [{ type: "text", text: JSON.stringify(result ?? null) }];
    const failed = (result as { ok?: unknown } | null)?.ok === false;
    const view = tool.view && !failed ? await tool.view(ctx, input.data, result) : null;
    return view ? { content, structuredContent: view as Record<string, unknown> } : { content };
  } catch (error) {
    // Only the tool and the type: messages and stacks may hold financial data.
    console.error("mcp tool failed:", name, error instanceof Error ? error.name : typeof error);
    return failure("The tool failed. Try again, or try a different request.");
  }
};

export const createMcpServer = (ctx: ToolContext): Server => {
  const prompts = mcpPrompts(ctx);
  const server = new Server(
    { name: "personal-finance-analyst", title: "My Finance", version: "1.0.0" },
    { capabilities: { tools: {}, resources: {}, ...(prompts.length ? { prompts: {} } : {}) }, instructions: mcpInstructions(ctx) }
  );

  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: agentTools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: listedSchema(tool),
      annotations: tool.readOnly ? { readOnlyHint: true } : { readOnlyHint: false, destructiveHint: Boolean(tool.destructive) },
      ...(toolMeta(tool) ? { _meta: toolMeta(tool) } : {}),
    })),
  }));
  server.setRequestHandler(CallToolRequestSchema, ({ params }) => callTool(ctx, params.name, params.arguments));
  server.setRequestHandler(ListResourcesRequestSchema, () => ({ resources: apps.map((app) => app.resource) }));
  server.setRequestHandler(ReadResourceRequestSchema, ({ params }) => {
    const app = apps.find((item) => item.resource.uri === params.uri);
    if (!app) throw new McpError(ErrorCode.InvalidParams, "Unknown resource");
    return { contents: [app.contents] };
  });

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
