/** `/api/mcp`: stateless Streamable HTTP behind a bearer token. */
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { rateLimit } from "@/lib/ai";
import { clientOfToken } from "@/lib/import/client";
import { readBody } from "@/lib/http/body";
import { CORS_HEADERS, json, limited } from "@/lib/oauth/http";
import { verifyBearer } from "@/lib/oauth/tokens";
import { requestBaseUrl, resourceMetadataUrl, resourceUrl } from "@/lib/oauth/urls";
import { createMcpServer } from "./server";

/** Room for statement text passed to an import tool. */
const PER_IP_PER_MINUTE = 3000;
/** Counted per account: a refresh gives a new token, and a user can hold several. */
const PER_USER_PER_MINUTE = 120;

const unauthorized = (base: string, hadToken: boolean): Response =>
  json({ error: hadToken ? "invalid_token" : "unauthorized" }, 401, {
    "WWW-Authenticate":
      `Bearer resource_metadata="${resourceMetadataUrl(base)}"` +
      (hadToken ? `, error="invalid_token", error_description="The token is invalid, expired or revoked."` : ""),
  });

export const handleMcp = async (request: Request): Promise<Response> => {
  try {
    const blocked = limited(request, "mcp", PER_IP_PER_MINUTE, 60 * 1000);
    if (blocked) return blocked;

    const base = requestBaseUrl(request);
    const token = /^Bearer +([^\s]+) *$/i.exec(request.headers.get("authorization") ?? "")?.[1];
    const grant = token ? verifyBearer(token, resourceUrl(base)) : null;
    if (!grant) return unauthorized(base, Boolean(token));

    const perUser = rateLimit(`mcp-user:${grant.userId}`, PER_USER_PER_MINUTE, 60 * 1000, { userId: grant.userId });
    if (!perUser.ok) {
      return json({ error: "rate_limited" }, 429, { "Retry-After": String(Math.ceil(perUser.retryAfterMs / 1000)) });
    }
    // Stateless: no server-to-client stream to open and no session to end.
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, { Allow: "POST" });

    const text = await readBody(request);
    if (text === null) return json({ error: "too_large" }, 413);
    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(text);
    } catch {
      return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
    }

    const server = createMcpServer({
      userId: grant.userId,
      source: "mcp",
      lang: grant.lang,
      baseUrl: base,
      client: clientOfToken(token!),
    });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    try {
      const response = await transport.handleRequest(request, { parsedBody });
      const headers = new Headers(response.headers);
      for (const [name, value] of Object.entries(CORS_HEADERS)) headers.set(name, value);
      headers.set("Cache-Control", "no-store");
      return new Response(response.body, { status: response.status, headers });
    } finally {
      // With JSON responses the body is complete by now.
      await server.close();
    }
  } catch (error) {
    console.error("mcp request failed:", error instanceof Error ? error.name : typeof error);
    return json({ error: "server_error" }, 500);
  }
};
