/** The public address of this server: the OAuth issuer and the protected resource. */
import { ACCESS_LEVELS } from "./types";

export const MCP_PATH = "/api/mcp";

/**
 * `APP_URL` when set (required behind a proxy that rewrites the host), otherwise the address the
 * request came to.
 */
export const baseUrl = (headers: Headers, fallbackUrl = "http://localhost:3000"): string => {
  if (process.env.APP_URL) return new URL(process.env.APP_URL).origin;
  const fallback = new URL(fallbackUrl);
  const host = headers.get("x-forwarded-host") ?? headers.get("host") ?? fallback.host;
  const proto = headers.get("x-forwarded-proto")?.split(",")[0].trim() ?? fallback.protocol.slice(0, -1);
  try {
    return new URL(`${proto === "https" ? "https" : "http"}://${host}`).origin;
  } catch {
    return fallback.origin;
  }
};

export const requestBaseUrl = (request: Request): string => baseUrl(request.headers, request.url);

/** Whether assistants that run in a company's cloud can reach this address: https, not a local one. */
export const isPublicUrl = (value: string): boolean => {
  const { protocol, hostname } = new URL(value);
  return (
    protocol === "https:" &&
    !/^(localhost|.+\.(localhost|local)|127\..+|10\..+|192\.168\..+|169\.254\..+|172\.(1[6-9]|2\d|3[01])\..+|\[.*\])$/.test(hostname)
  );
};

export const resourceUrl = (base: string): string => `${base}${MCP_PATH}`;

export const resourceMetadataUrl = (base: string): string => `${base}/.well-known/oauth-protected-resource${MCP_PATH}`;

/** Whether a client's `resource` indicator names this MCP server (RFC 8707). */
export const isOwnResource = (value: string, base: string): boolean => {
  try {
    const url = new URL(value);
    if (url.search || url.hash) return false;
    return `${url.origin}${url.pathname.replace(/\/+$/, "")}` === resourceUrl(base);
  } catch {
    return false;
  }
};

export const authorizationServerMetadata = (base: string) => ({
  issuer: base,
  authorization_endpoint: `${base}/oauth/authorize`,
  token_endpoint: `${base}/api/oauth/token`,
  registration_endpoint: `${base}/api/oauth/register`,
  revocation_endpoint: `${base}/api/oauth/revoke`,
  response_types_supported: ["code"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  code_challenge_methods_supported: ["S256"],
  token_endpoint_auth_methods_supported: ["none"],
  revocation_endpoint_auth_methods_supported: ["none"],
  scopes_supported: [...ACCESS_LEVELS],
  authorization_response_iss_parameter_supported: true,
});

export const protectedResourceMetadata = (base: string) => ({
  resource: resourceUrl(base),
  authorization_servers: [base],
  scopes_supported: [...ACCESS_LEVELS],
  bearer_methods_supported: ["header"],
  resource_name: "Personal Finance Analyst",
});

/** `CHATGPT_PLUGIN_URL`: the plugin's page in OpenAI's directory. Only a chatgpt.com address counts. */
export const chatgptPluginUrl = (): string | null => {
  const value = process.env.CHATGPT_PLUGIN_URL;
  return value?.startsWith("https://chatgpt.com/plugins/") ? value : null;
};
