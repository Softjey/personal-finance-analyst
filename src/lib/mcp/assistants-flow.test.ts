/**
 * Scripted clients that register and sign in the way each assistant is documented (or observed) to,
 * against the real routes: registration, consent, code, token, refresh.
 */
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as challenge } from "@/app/.well-known/openai-apps-challenge/route";
import { POST as consent } from "@/app/api/oauth/authorize/route";
import { POST as register } from "@/app/api/oauth/register/route";
import { POST as tokenEndpoint } from "@/app/api/oauth/token/route";
import { createSession } from "@/lib/auth/session";
import { listConnections } from "@/lib/oauth/tokens";
import { chatgptPluginUrl } from "@/lib/oauth/urls";
import { createAccountId, useTempDataDir } from "@/test-utils";
import { handleMcp } from "./handler";

const cookieJar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { value: cookieJar.get(name) } : undefined),
    set: (name: string, value: string) => void cookieJar.set(name, value),
    delete: (name: string) => void cookieJar.delete(name),
  }),
}));

const BASE = "https://finance.example.com";
const RESOURCE = `${BASE}/api/mcp`;

const post = (path: string, body: string, type: string, headers: Record<string, string> = {}) =>
  new Request(`${BASE}${path}`, { method: "POST", body, headers: { "content-type": type, ...headers } });

const google = (path: string) =>
  ["", "-sandbox", "-test"].map((host) => `https://oauth-redirect${host}.googleusercontent.com/${path}/user_bound_custom-mcp-52daa21e`);

/** `[label on the Connect page, client_name, redirect_uris, the one used]` */
const CLIENTS: [string, string, string[], string?][] = [
  ["claude", "Claude", ["https://claude.ai/api/mcp/auth_callback"]],
  ["chatgpt", "ChatGPT", ["https://chatgpt.com/connector_platform_oauth_redirect"]],
  ["gemini", "Gemini", [...google("r"), ...google("a")]],
  ["grok", "Grok", ["https://grok.com/connectors-oauth-exchange-code/"]],
  ["perplexity", "Perplexity", ["https://www.perplexity.ai/rest/connections/oauth_callback"]],
  ["mistral", "Mistral", ["https://callback.mistral.ai/v1/integrations_auth/oauth2_callback"]],
  ["antigravity", "Antigravity", ["https://antigravity.google/oauth-callback"]],
  ["claude-code", "Claude Code", ["http://localhost/callback", "http://127.0.0.1/callback"], "http://localhost:53111/callback"],
  ["codex", "Codex", ["http://127.0.0.1/callback"], "http://127.0.0.1:41000/callback"],
  ["gemini-cli", "Gemini CLI MCP Client", ["http://localhost:7777/oauth/callback"]],
  ["vscode", "Visual Studio Code", ["http://127.0.0.1:33418/", "https://vscode.dev/redirect"], "http://127.0.0.1:33418/"],
  ["cursor", "Cursor", ["http://localhost:8787/callback", "https://www.cursor.com/agents/mcp/oauth/callback"]],
];

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
  vi.stubEnv("APP_URL", BASE);
});
afterEach(() => {
  temp.cleanup();
  cookieJar.clear();
  vi.unstubAllEnvs();
});

describe.each(CLIENTS)("%s", (label, clientName, redirectUris, used = redirectUris[0]) => {
  it("registers, signs in and calls the server", async () => {
    const userId = createAccountId();
    cookieJar.set("pfa_session", createSession(userId));

    const registered = await register(
      post("/api/oauth/register", JSON.stringify({ client_name: clientName, redirect_uris: redirectUris, application_type: "native", token_endpoint_auth_method: "none" }), "application/json")
    );
    expect(registered.status).toBe(201);
    const { client_id } = (await registered.json()) as { client_id: string };

    const verifier = "v".repeat(64);
    const form = new URLSearchParams({
      response_type: "code",
      client_id,
      redirect_uri: used,
      state: "s1",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      resource: RESOURCE,
      decision: "allow",
      access: "read",
    });
    const approved = await consent(
      post("/api/oauth/authorize", form.toString(), "application/x-www-form-urlencoded", { origin: BASE, host: "finance.example.com" })
    );
    expect(approved.status).toBe(303);
    const back = new URL(approved.headers.get("location")!);
    expect(`${back.origin}${back.pathname}`).toBe(used);
    expect([back.searchParams.get("state"), back.searchParams.get("iss")]).toEqual(["s1", BASE]);

    const exchange = (params: Record<string, string>) =>
      tokenEndpoint(post("/api/oauth/token", new URLSearchParams({ ...params, client_id, resource: RESOURCE }).toString(), "application/x-www-form-urlencoded"));
    const tokens = await exchange({ grant_type: "authorization_code", code: back.searchParams.get("code")!, redirect_uri: used, code_verifier: verifier });
    expect(tokens.status).toBe(200);
    const { access_token, refresh_token } = (await tokens.json()) as { access_token: string; refresh_token: string };
    expect((await exchange({ grant_type: "refresh_token", refresh_token })).status).toBe(200);
    expect(listConnections(userId).map((item) => item.assistant)).toEqual([label]);

    const ping = await handleMcp(
      post("/api/mcp", JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }), "application/json", {
        authorization: `Bearer ${access_token}`,
        accept: "application/json, text/event-stream",
      })
    );
    expect(ping.status).toBeLessThan(500);
  });
});

describe("a client of the newest specification (2026-07-28)", () => {
  it("gets an answer it falls back to `initialize` on, not a modern error", async () => {
    const userId = createAccountId();
    const { createPersonalToken } = await import("@/lib/oauth/tokens");
    const { token } = createPersonalToken({ userId, label: "t", scopes: ["read"], lang: "en" });
    const meta = { "io.modelcontextprotocol/protocolVersion": "2026-07-28" };
    const response = await handleMcp(
      post("/api/mcp", JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: meta } }), "application/json", {
        authorization: `Bearer ${token}`,
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2026-07-28",
        "mcp-method": "tools/list",
      })
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error?: { code: number } };
    // The specification's own errors (-32020 to -32099) would tell the client to stay modern.
    expect(body.error?.code).toBeGreaterThan(-32020);
  });
});

describe("what OpenAI's directory needs", () => {
  it("shows the domain token only when one is set", async () => {
    expect((challenge()).status).toBe(404);
    vi.stubEnv("OPENAI_APPS_CHALLENGE", "token-123");
    expect(await challenge().text()).toBe("token-123");
  });

  it("takes only a chatgpt.com plugin page as the one-click link", () => {
    expect(chatgptPluginUrl()).toBeNull();
    vi.stubEnv("CHATGPT_PLUGIN_URL", "https://evil.example/plugins/x");
    expect(chatgptPluginUrl()).toBeNull();
    vi.stubEnv("CHATGPT_PLUGIN_URL", "https://chatgpt.com/plugins/plugin_x");
    expect(chatgptPluginUrl()).toBe("https://chatgpt.com/plugins/plugin_x");
  });
});
