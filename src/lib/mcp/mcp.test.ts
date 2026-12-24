/** The SDK's own client against the real route handlers, plus the ways an attacker would try it. */
import { UnauthorizedError, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { OAuthClientInformationMixed, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as authServerMetadata } from "@/app/.well-known/oauth-authorization-server/[[...path]]/route";
import { GET as resourceMetadata } from "@/app/.well-known/oauth-protected-resource/[[...path]]/route";
import { DELETE as deleteConnection, POST as createToken } from "@/app/api/connections/route";
import { POST as consent } from "@/app/api/oauth/authorize/route";
import { POST as register } from "@/app/api/oauth/register/route";
import { POST as revoke } from "@/app/api/oauth/revoke/route";
import { POST as signIn } from "@/app/api/oauth/sign-in/route";
import { POST as tokenEndpoint } from "@/app/api/oauth/token/route";
import { createSession, createUser, regenerateAccessKey } from "@/lib/auth/session";
import { openAppDb } from "@/lib/db";
import { parseAuthorization } from "@/lib/oauth/authorize";
import { cleanName, cleanupOAuth, matchesRedirect, UNUSED_CLIENT_TTL_MS } from "@/lib/oauth/clients";
import { ACCESS_TTL_MS, CODE_TTL_MS, listConnections, REFRESH_TTL_MS, verifyBearer } from "@/lib/oauth/tokens";
import { preflight } from "@/lib/oauth/http";
import { useTempDataDir } from "@/test-utils";
import { handleMcp } from "./handler";

const cookieJar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { value: cookieJar.get(name) } : undefined),
    set: (name: string, value: string) => void cookieJar.set(name, value),
    delete: (name: string) => void cookieJar.delete(name),
  }),
}));

vi.mock("@/lib/agent/registry", async () => {
  const { z } = await import("zod");
  const tools = [
    {
      name: "who_am_i",
      description: "Read",
      scope: "read",
      input: z.object({ note: z.string().optional() }),
      execute: async (ctx: { userId: string }) => ({ userId: ctx.userId }),
    },
    {
      name: "change",
      description: "Write",
      scope: "write",
      input: z.object({ value: z.number() }),
      execute: async () => {
        throw new Error("secret internal detail 1234.56");
      },
    },
  ];
  const toolsFor = (ctx: { scopes: Set<string> }) => tools.filter((tool) => ctx.scopes.has(tool.scope));
  return {
    toolsFor,
    runTool: async (ctx: { userId: string; scopes: Set<string> }, name: string, raw: unknown) => {
      const tool = toolsFor(ctx).find((item) => item.name === name)!;
      return (tool.execute as (context: typeof ctx, input: unknown) => Promise<unknown>)(ctx, tool.input.parse(raw));
    },
  };
});

const BASE = "http://localhost:3105";
const MCP = `${BASE}/api/mcp`;
const REDIRECT = "http://127.0.0.1:5000/callback";

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
  cookieJar.clear();
});
afterEach(() => {
  vi.useRealTimers();
  temp.cleanup();
});

/** What Next would do with these addresses. */
const serve = async (input: string | URL, init?: RequestInit): Promise<Response> => {
  const request = new Request(input, init);
  const { pathname } = new URL(request.url);
  const wellKnown = (prefix: string) => ({
    params: Promise.resolve({ path: pathname.slice(prefix.length).split("/").filter(Boolean) }),
  });
  if (pathname === "/api/mcp") return handleMcp(request);
  if (pathname.startsWith("/.well-known/oauth-protected-resource")) {
    return resourceMetadata(request, wellKnown("/.well-known/oauth-protected-resource"));
  }
  if (pathname.startsWith("/.well-known/oauth-authorization-server")) {
    return authServerMetadata(request, wellKnown("/.well-known/oauth-authorization-server"));
  }
  if (pathname === "/api/oauth/register") return register(request);
  if (pathname === "/api/oauth/token") return tokenEndpoint(request);
  return new Response("not found", { status: 404 });
};

const post = (path: string, fields: Record<string, string>, headers: Record<string, string> = {}) =>
  new Request(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", origin: BASE, host: "localhost:3105", ...headers },
    body: new URLSearchParams(fields).toString(),
  });

const signedIn = (): string => {
  const userId = createUser();
  cookieJar.set("pfa_session", createSession(userId));
  return userId;
};

/** Presses a button on the consent page; returns where the browser is sent. */
const decide = async (url: URL, choice: Record<string, string> = {}, headers?: Record<string, string>) => {
  const response = await consent(
    post("/api/oauth/authorize", { ...Object.fromEntries(url.searchParams), decision: "allow", access: "write", lang: "en", ...choice }, headers)
  );
  return { status: response.status, location: new URL(response.headers.get("location") ?? "/", BASE) };
};

class Provider implements OAuthClientProvider {
  info?: OAuthClientInformationMixed;
  saved?: OAuthTokens;
  verifier = "";
  authorizationUrl?: URL;
  redirectUrl = REDIRECT;
  clientMetadata = { client_name: "Test app", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none" };
  state = () => "xyz";
  clientInformation = () => this.info;
  saveClientInformation = (info: OAuthClientInformationMixed) => void (this.info = info);
  tokens = () => this.saved;
  saveTokens = (tokens: OAuthTokens) => void (this.saved = tokens);
  redirectToAuthorization = (url: URL) => void (this.authorizationUrl = url);
  saveCodeVerifier = (verifier: string) => void (this.verifier = verifier);
  codeVerifier = () => this.verifier;
}

const transportFor = (provider: Provider) =>
  new StreamableHTTPClientTransport(new URL(MCP), { authProvider: provider, fetch: serve });

/** Discovery, registration and the redirect to consent, as the SDK does them. */
const startFlow = async (provider = new Provider()) => {
  const transport = transportFor(provider);
  await expect(new Client({ name: "test", version: "1" }).connect(transport)).rejects.toBeInstanceOf(UnauthorizedError);
  return { provider, transport, url: provider.authorizationUrl! };
};

const connect = async (access = "write") => {
  const { provider, transport, url } = await startFlow();
  const { location } = await decide(url, { access });
  await transport.finishAuth(location.searchParams.get("code")!);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(transportFor(provider));
  return { client, provider };
};

const exchange = async (fields: Record<string, string>) => {
  const response = await tokenEndpoint(post("/api/oauth/token", fields));
  return { status: response.status, body: await response.json() };
};

const getCode = async () => {
  const flow = await startFlow();
  const { location } = await decide(flow.url);
  const fields = {
    grant_type: "authorization_code",
    client_id: flow.provider.info!.client_id,
    code: location.searchParams.get("code")!,
    redirect_uri: REDIRECT,
    code_verifier: flow.provider.verifier,
  };
  return { ...flow, location, fields };
};

const rpc = (token: string | null, method = "tools/list") =>
  serve(MCP, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: {} }),
  });

describe("MCP over OAuth", () => {
  it("challenges, registers, asks for consent and then serves the tools", async () => {
    const challenge = await rpc(null);
    expect(challenge.status).toBe(401);
    expect(challenge.headers.get("www-authenticate")).toContain(
      `resource_metadata="${BASE}/.well-known/oauth-protected-resource/api/mcp"`
    );
    const userId = signedIn();
    const { client, provider } = await connect();
    expect(provider.authorizationUrl!.searchParams.get("resource")).toBe(MCP);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => [tool.name, tool.annotations?.readOnlyHint, tool.annotations?.destructiveHint])).toEqual([
      ["who_am_i", true, false],
      ["change", false, false],
    ]);
    const result = await client.callTool({ name: "who_am_i", arguments: {} });
    expect(result.content).toEqual([{ type: "text", text: JSON.stringify({ userId }) }]);
    expect(client.getInstructions()).toContain("English");
    expect(listConnections(userId)).toMatchObject([{ kind: "app", name: "Test app", write: true }]);
    const stored = JSON.stringify([
      openAppDb().prepare("SELECT * FROM oauth_tokens").all(),
      openAppDb().prepare("SELECT * FROM oauth_codes").all(),
    ]);
    expect(stored).not.toContain(provider.saved!.access_token);
    expect(stored).not.toContain(provider.saved!.refresh_token);
  });

  it("keeps internal errors to itself and explains bad input", async () => {
    signedIn();
    const { client } = await connect();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failed = await client.callTool({ name: "change", arguments: { value: 1 } });
    expect(failed.isError).toBe(true);
    expect(JSON.stringify([failed, log.mock.calls])).not.toContain("secret internal");
    log.mockRestore();
    const invalid = await client.callTool({ name: "change", arguments: { value: "x" } });
    expect(invalid.isError).toBe(true);
    expect(JSON.stringify(invalid.content)).toContain("value");
  });

  it("does not let a read-only connection see or call a write tool", async () => {
    signedIn();
    const { client, provider } = await connect("read");
    expect(provider.saved!.scope).toBe("read");
    expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(["who_am_i"]);
    const refused = await client.callTool({ name: "change", arguments: { value: 1 } });
    expect(refused.isError).toBe(true);
    expect(JSON.stringify(refused.content)).toContain("read-only");
    const upgrade = await exchange({
      grant_type: "refresh_token",
      client_id: provider.info!.client_id,
      refresh_token: provider.saved!.refresh_token!,
      scope: "read write",
    });
    expect(upgrade.body.error).toBe("invalid_scope");
  });

  it("revokes everything when a code is used twice", async () => {
    signedIn();
    const { fields, location } = await getCode();
    expect(location.searchParams.get("state")).toBe("xyz");
    expect(location.searchParams.get("iss")).toBe(BASE);
    const first = await exchange(fields);
    expect(first.status).toBe(200);
    expect((await rpc(first.body.access_token)).status).toBe(200);
    expect((await exchange(fields)).body.error).toBe("invalid_grant");
    expect((await rpc(first.body.access_token)).status).toBe(401);
  });

  it.each([
    ["a wrong verifier", { code_verifier: "a".repeat(43) }],
    ["another redirect address", { redirect_uri: "http://127.0.0.1:5001/callback" }],
    ["another client", { client_id: "someone-else" }],
    ["another resource", { resource: "https://evil.test/api/mcp" }],
  ])("refuses a code with %s", async (_, change) => {
    signedIn();
    const { fields } = await getCode();
    expect((await exchange({ ...fields, ...change })).status).toBe(400);
  });

  it("lets a code live one minute and tries a verifier only once", async () => {
    signedIn();
    const { fields } = await getCode();
    await exchange({ ...fields, code_verifier: "a".repeat(43) });
    expect((await exchange(fields)).body.error).toBe("invalid_grant");
    const late = await getCode();
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + CODE_TTL_MS });
    expect((await exchange(late.fields)).body.error).toBe("invalid_grant");
  });

  it("rotates refresh tokens and ends the connection when an old one comes back", async () => {
    signedIn();
    const { provider } = await connect();
    const refresh = (value: string) =>
      exchange({ grant_type: "refresh_token", client_id: provider.info!.client_id, refresh_token: value });
    const old = provider.saved!;
    const next = await refresh(old.refresh_token!);
    expect(next.status).toBe(200);
    expect(next.body.refresh_token).not.toBe(old.refresh_token);
    expect((await rpc(old.access_token)).status).toBe(401);
    expect((await rpc(next.body.access_token)).status).toBe(200);
    expect((await refresh(old.refresh_token!)).body.error).toBe("invalid_grant");
    expect((await rpc(next.body.access_token)).status).toBe(401);
    expect((await refresh(next.body.refresh_token)).body.error).toBe("invalid_grant");
  });

  it("expires access and refresh tokens", async () => {
    signedIn();
    const { provider } = await connect();
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + ACCESS_TTL_MS });
    expect((await rpc(provider.saved!.access_token)).status).toBe(401);
    vi.setSystemTime(Date.now() + REFRESH_TTL_MS);
    const late = await exchange({
      grant_type: "refresh_token",
      client_id: provider.info!.client_id,
      refresh_token: provider.saved!.refresh_token!,
    });
    expect(late.body.error).toBe("invalid_grant");
  });

  it("revokes through the revocation endpoint only for the client that owns the token", async () => {
    signedIn();
    const { provider } = await connect();
    const token = provider.saved!.refresh_token!;
    await revoke(post("/api/oauth/revoke", { token, client_id: "someone-else" }));
    expect((await rpc(provider.saved!.access_token)).status).toBe(200);
    await revoke(post("/api/oauth/revoke", { token, client_id: provider.info!.client_id }));
    expect((await rpc(provider.saved!.access_token)).status).toBe(401);
  });

  it("tells an app with a forgotten client id to register again", async () => {
    const refused = await exchange({ grant_type: "refresh_token", client_id: "gone", refresh_token: "pfa_rt_x" });
    expect(refused.body.error).toBe("invalid_client");
  });

  it("does not accept a token meant for another address", async () => {
    signedIn();
    const { provider } = await connect();
    expect(verifyBearer(provider.saved!.access_token, MCP)).not.toBeNull();
    expect(verifyBearer(provider.saved!.access_token, "https://other.test/api/mcp")).toBeNull();
    expect(verifyBearer(provider.saved!.refresh_token!, MCP)).toBeNull();
  });
});

describe("consent", () => {
  it("needs this site as origin, a session, and never creates an account", async () => {
    const { url } = await startFlow();
    const users = () => (openAppDb().prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;
    const anonymous = await decide(url);
    expect(anonymous.location.pathname).toBe("/oauth/authorize");
    expect(users()).toBe(0);
    signedIn();
    expect((await decide(url, {}, { origin: "https://evil.test" })).status).toBe(403);
    expect(openAppDb().prepare("SELECT * FROM oauth_codes").all()).toEqual([]);
  });

  it("returns access_denied on refusal and never more than was asked", async () => {
    signedIn();
    const { url, provider } = await startFlow();
    const denied = await decide(url, { decision: "deny" });
    expect(denied.location.searchParams.get("error")).toBe("access_denied");
    expect(denied.location.searchParams.get("code")).toBeNull();
    url.searchParams.set("scope", "read");
    const { location } = await decide(url, { access: "write" });
    const tokens = await exchange({
      grant_type: "authorization_code",
      client_id: provider.info!.client_id,
      code: location.searchParams.get("code")!,
      redirect_uri: REDIRECT,
      code_verifier: provider.verifier,
    });
    expect(tokens.body.scope).toBe("read");
  });

  it("never redirects an invalid request", async () => {
    signedIn();
    const { url } = await startFlow();
    for (const [name, value, problem] of [
      ["redirect_uri", "https://evil.test/callback", "bad_redirect"],
      ["redirect_uri", "http://localhost:5000/callback", "bad_redirect"],
      ["client_id", "nope", "unknown_client"],
      ["code_challenge_method", "plain", "bad_request"],
      ["code_challenge", "short", "bad_request"],
      ["response_type", "token", "bad_request"],
      ["resource", "https://evil.test/api/mcp", "bad_request"],
    ]) {
      const changed = new URL(url);
      changed.searchParams.set(name, value);
      expect(parseAuthorization(changed.searchParams, BASE)).toEqual({ problem });
      const { location } = await decide(changed);
      expect(location.origin + location.pathname, name).toBe(`${BASE}/oauth/authorize`);
    }
  });

  it("signs in with an access key, returning only to our own pages", async () => {
    const userId = createUser();
    const key = regenerateAccessKey(userId);
    const submit = (access_key: string, return_to: string) => signIn(post("/api/oauth/sign-in", { access_key, return_to }));
    const wrong = await submit("nope", "/oauth/authorize?client_id=a");
    expect(wrong.headers.get("location")).toBe("/oauth/authorize?client_id=a&error=key");
    expect(cookieJar.size).toBe(0);
    for (const evil of ["https://evil.test", "//evil.test", "/oauth/authorize/../../x"]) {
      expect((await submit(key, evil)).headers.get("location")).toBe("/connect");
    }
    expect(cookieJar.size).toBe(1);
    for (let attempt = 0; attempt < 120; attempt += 1) await submit("nope", "/connect");
    expect((await submit(key, "/connect")).headers.get("location")).toBe("/connect?error=limit");
  });
});

describe("browser clients", () => {
  it("may send the headers of newer protocol versions, and are refused those versions in a way they fall back from", async () => {
    const allowed = preflight().headers.get("access-control-allow-headers")!.toLowerCase();
    for (const name of ["authorization", "content-type", "mcp-protocol-version", "mcp-method", "mcp-name"]) {
      expect(allowed).toContain(name);
    }
    signedIn();
    const { client, provider } = await connect();
    await client.close();
    const modern = await serve(MCP, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${provider.saved!.access_token}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "MCP-Protocol-Version": "2026-07-28",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "server/discover", params: {} }),
    });
    expect(modern.status).toBe(400);
  });
});

describe("registration", () => {
  const send = (body: unknown, headers: Record<string, string> = {}) =>
    register(new Request(`${BASE}/api/oauth/register`, { method: "POST", headers, body: JSON.stringify(body) }));

  it("accepts only https and loopback redirect addresses", async () => {
    for (const uri of ["http://evil.test/cb", "javascript:alert(1)", "custom://cb", "https://a.test/#x", "https://u:p@a.test/", "https://a.test/\r\nX: 1"]) {
      expect((await send({ redirect_uris: [uri] })).status, uri).toBe(400);
    }
    expect((await send({})).status).toBe(400);
    expect((await send({ redirect_uris: ["https://claude.ai/api/mcp/auth_callback"] })).status).toBe(201);
  });

  it("matches redirect addresses exactly, except for the loopback port", () => {
    const registered = ["https://app.test/cb", "http://localhost/callback"];
    expect(matchesRedirect(registered, "http://localhost:3118/callback")).toBe(true);
    expect(matchesRedirect(registered, "https://app.test/cb")).toBe(true);
    for (const other of ["https://app.test:444/cb", "https://app.test/cb?x=1", "https://app.test/cb/", "http://127.0.0.1:3118/callback", "http://localhost:3118/other"]) {
      expect(matchesRedirect(registered, other), other).toBe(false);
    }
  });

  it("strips characters that could disguise a name", () => {
    expect(cleanName("Claude‮\u0000\n ​x")).toBe("Claude x");
  });

  it("removes clients nobody connected, after a while", async () => {
    signedIn();
    await connect();
    await send({ redirect_uris: [REDIRECT] });
    const count = () => (openAppDb().prepare("SELECT COUNT(*) AS n FROM oauth_clients").get() as { n: number }).n;
    cleanupOAuth();
    expect(count()).toBe(2);
    cleanupOAuth(Date.now() + UNUSED_CLIENT_TTL_MS);
    expect(count()).toBe(1);
  });

  it("is rate limited per address", async () => {
    vi.stubEnv("TRUSTED_IP_HEADER", "x-real-ip");
    const from = async (address: string) => (await send({}, { "x-real-ip": address })).status;
    for (let attempt = 0; attempt < 300; attempt += 1) await from("192.0.2.1");
    expect(await from("192.0.2.1")).toBe(429);
    expect(await from("192.0.2.2")).toBe(400);
    vi.unstubAllEnvs();
  });
});

describe("personal tokens", () => {
  const request = (method: string, body: unknown, origin = BASE) =>
    new Request(`${BASE}/api/connections`, {
      method,
      headers: { origin, host: "localhost:3105", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  it("are scoped, shown once, and revocable only by their owner", async () => {
    const body = { label: "Laptop", write: false, lang: "en" };
    expect((await createToken(request("POST", body))).status).toBe(401);
    const owner = signedIn();
    expect((await createToken(request("POST", body, "https://evil.test"))).status).toBe(403);
    const { id, token } = await (await createToken(request("POST", body))).json();
    const client = new Client({ name: "cli", version: "1" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(MCP), {
        fetch: serve,
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      })
    );
    expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(["who_am_i"]);
    expect(listConnections(owner)).toMatchObject([{ kind: "token", name: "Laptop", write: false }]);
    expect(listConnections(owner)[0].lastUsedAt).not.toBeNull();
    expect(JSON.stringify(openAppDb().prepare("SELECT * FROM oauth_tokens").all())).not.toContain(token);

    const stranger = signedIn();
    expect(listConnections(stranger)).toEqual([]);
    await deleteConnection(request("DELETE", { id }));
    expect((await rpc(token)).status).toBe(200);
    cookieJar.set("pfa_session", createSession(owner));
    await deleteConnection(request("DELETE", { id }));
    expect((await rpc(token)).status).toBe(401);
  });

  it("give each user only their own data", async () => {
    const make = async () => {
      const userId = signedIn();
      const { token } = await (await createToken(request("POST", { label: "a", write: true, lang: "uk" }))).json();
      return { userId, token };
    };
    const first = await make();
    const second = await make();
    for (const { userId, token } of [first, second]) {
      const response = await serve(MCP, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        // A user id in the input changes nothing.
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "who_am_i", arguments: { userId: first.userId } } }),
      });
      expect((await response.json()).result.content[0].text).toBe(JSON.stringify({ userId }));
    }
  });

  it("are limited per account, however many tokens it holds", async () => {
    signedIn();
    const { token } = await (await createToken(request("POST", { label: "a", write: true, lang: "uk" }))).json();
    let response = new Response();
    for (let attempt = 0; attempt < 121; attempt += 1) response = await rpc(token);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBeTruthy();
    const second = await (await createToken(request("POST", { label: "b", write: true, lang: "uk" }))).json();
    expect((await rpc(second.token)).status).toBe(429);
  });

  it("does not read a huge body into memory", async () => {
    signedIn();
    const huge = request("POST", { label: "x".repeat(100_000), write: false, lang: "en" });
    expect((await createToken(huge)).status).toBe(400);
    expect(huge.bodyUsed).toBe(true);
    expect((await deleteConnection(request("DELETE", { id: "x".repeat(100_000) }))).status).toBe(400);
  });

  it("answers GET with 405 and refuses oversized or broken bodies", async () => {
    signedIn();
    const { token } = await (await createToken(request("POST", { label: "a", write: true, lang: "uk" }))).json();
    const headers = { Authorization: `Bearer ${token}` };
    expect((await serve(MCP, { headers })).status).toBe(405);
    expect((await serve(MCP, { method: "POST", headers, body: "{" })).status).toBe(400);
    expect((await serve(MCP, { method: "POST", headers, body: "x".repeat(5 * 1024 * 1024) })).status).toBe(413);
  });
});
