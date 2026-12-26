/** A minimal MCP client over Streamable HTTP with JSON responses: for scripted agents and checks. */
import { InfraError } from "./types.ts";

export interface McpClient {
  listTools: () => Promise<{ name: string }[]>;
  /** The tool's JSON result; throws on a protocol error, returns `{ error }` on a tool error. */
  call: (name: string, args?: unknown) => Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

export const mcpClient = (url: string, token: string): McpClient => {
  let id = 0;
  const rpc = async (method: string, params: unknown): Promise<any> => { // eslint-disable-line @typescript-eslint/no-explicit-any
    for (let attempt = 0; ; attempt += 1) {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
      }).catch(() => {
        throw new InfraError("mcp unreachable");
      });
      if (response.status === 429 && attempt < 5) {
        await new Promise((resolve) => setTimeout(resolve, Number(response.headers.get("retry-after") ?? 5) * 1000));
        continue;
      }
      if (!response.ok) throw new InfraError(`mcp http ${response.status}`);
      const body = (await response.json()) as { result?: unknown; error?: { message: string } };
      if (body.error) throw new Error(`mcp: ${body.error.message}`);
      return body.result;
    }
  };
  return {
    listTools: async () => (await rpc("tools/list", {})).tools,
    call: async (name, args = {}) => {
      const result = await rpc("tools/call", { name, arguments: args });
      const text = result.content?.[0]?.text ?? "";
      if (result.isError) return { error: text };
      try {
        return JSON.parse(text);
      } catch {
        return text;
      }
    },
  };
};
