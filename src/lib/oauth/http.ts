/** Shared by the OAuth and MCP routes: CORS, no-store JSON, body limits and rate limits. */
import { clientIp, hashIp, rateLimit } from "@/lib/ai";
import { OAuthError } from "./types";

/** Safe for any origin: these routes never read cookies. */
export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  // Mcp-Method and Mcp-Name: newer clients send them first and fall back when we do not speak that version.
  "Access-Control-Allow-Headers":
    "Authorization, Content-Type, Accept, Last-Event-ID, Mcp-Protocol-Version, Mcp-Session-Id, Mcp-Method, Mcp-Name",
  "Access-Control-Expose-Headers": "WWW-Authenticate",
  "Access-Control-Max-Age": "86400",
};

export const preflight = (): Response => new Response(null, { status: 204, headers: CORS_HEADERS });

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  Response.json(body, { status, headers: { ...CORS_HEADERS, "Cache-Control": "no-store", ...headers } });

export const oauthErrorResponse = (error: unknown): Response => {
  if (error instanceof OAuthError) return json({ error: error.code, error_description: error.description }, error.status);
  // Only the type: messages may carry data.
  console.error("oauth request failed:", error instanceof Error ? error.name : typeof error);
  return json({ error: "server_error" }, 500);
};

/**
 * Cloud assistants call from a few shared addresses, so limits on the routes they use are high.
 * A 429 when `name` is over its limit. Without a trusted client address everyone shares one bucket,
 * ten times larger.
 */
export const limited = (request: Request, name: string, perIp: number, windowMs: number): Response | null => {
  const ip = clientIp(request);
  const result = ip
    ? rateLimit(`${name}:${hashIp(ip)}`, perIp, windowMs)
    : rateLimit(`${name}:all`, perIp * 10, windowMs);
  if (result.ok) return null;
  return json({ error: "rate_limited" }, 429, { "Retry-After": String(Math.ceil(result.retryAfterMs / 1000)) });
};

/** The body as text, or null when it is larger than `maxBytes`. */
export const readBody = async (request: Request, maxBytes: number): Promise<string | null> => {
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) return null;
  if (!request.body) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > maxBytes) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
};

export const readForm = async (request: Request): Promise<URLSearchParams> => {
  const body = await readBody(request, 16 * 1024);
  if (body === null) throw new OAuthError("invalid_request", "Request is too large.", 413);
  return new URLSearchParams(body);
};
