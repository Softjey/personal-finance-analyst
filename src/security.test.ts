/**
 * Walks every route file. A new handler that changes data is held to the same rules without anyone
 * remembering to add it here: same origin, a rate limit, and a body that is never read past its limit.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createSession, createUser, resolveSession } from "@/lib/auth/session";
import { registerClient } from "@/lib/oauth/clients";
import { createAccountId, useTempDataDir } from "@/test-utils";

/**
 * Routes called by programs, not by the app's pages: they are authorised by what the request carries
 * and must never read cookies, so another site gains nothing by calling them. Adding a route here
 * needs that to be true.
 */
const COOKIELESS = new Set(["api/mcp", "api/oauth/register", "api/oauth/revoke", "api/oauth/token", "api/upload/[token]"]);

const jar = new Map<string, string>();
let cookieReads = 0;
let limiterFull = false;

vi.mock("next/headers", () => ({
  cookies: async () => {
    cookieReads += 1;
    return {
      get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
      set: (name: string, value: string) => void jar.set(name, value),
      delete: (name: string) => void jar.delete(name),
    };
  },
  headers: async () => new Headers(),
}));

vi.mock("@/lib/ai/rate-limit", async (original) => {
  const real = await original<typeof import("@/lib/ai/rate-limit")>();
  return {
    ...real,
    rateLimit: (...args: Parameters<typeof real.rateLimit>) =>
      limiterFull ? { ok: false, remaining: 0, retryAfterMs: 1000 } : real.rateLimit(...args),
    limitByIp: (...args: Parameters<typeof real.limitByIp>) =>
      limiterFull ? real.tooManyRequests(1000) : real.limitByIp(...args),
  };
});

const APP = path.join(import.meta.dirname, "app");
const METHODS = ["POST", "PUT", "PATCH", "DELETE"] as const;
type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;

const files = (readdirSync(APP, { recursive: true }) as string[]).filter((file) => /(^|\/)route\.[tj]sx?$/.test(file));
const handlers: { route: string; method: string; run: Handler }[] = [];
for (const file of files) {
  const handlersOf = (await import(/* @vite-ignore */ path.join(APP, file))) as Record<string, Handler>;
  for (const method of METHODS) {
    if (handlersOf[method]) handlers.push({ route: path.dirname(file), method, run: handlersOf[method] });
  }
}

const MB = 1024 * 1024;
/** The largest body any route accepts: an account import. */
const LARGEST_BODY = 50 * MB;

/** An endless-looking body that counts how much of it was taken. */
const hugeBody = () => {
  const chunk = new Uint8Array(MB).fill(97);
  const state = { pulled: 0 };
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (state.pulled >= 200 * MB) return controller.close();
        state.pulled += chunk.byteLength;
        controller.enqueue(chunk);
      },
    },
    { highWaterMark: 0 }
  );
  return { stream, state };
};

const request = (route: string, method: string, headers: Record<string, string>, body?: BodyInit) =>
  new Request(`http://localhost/${route}`, {
    method,
    headers: {
      host: "localhost",
      "content-type": route === "api/import/uploads" ? "multipart/form-data; boundary=x" : "application/json",
      ...headers,
    },
    ...(body === undefined ? {} : { body, duplex: "half" }),
  } as RequestInit);

const call = (handler: (typeof handlers)[number], input: Request) =>
  handler.run(input, { params: Promise.resolve({ id: "none" }) });

let temp: ReturnType<typeof useTempDataDir>;
let token = "";
let userId = "";

beforeAll(() => {
  temp = useTempDataDir();
  vi.stubEnv("AI_PROVIDER", "mock");
});
afterAll(() => {
  vi.unstubAllEnvs();
  temp.cleanup();
});
beforeEach(() => {
  limiterFull = false;
  cookieReads = 0;
  userId = createAccountId();
  token = createSession(userId);
  jar.clear();
  jar.set("pfa_session", token);
});

const refusedByLimit = (response: Response): boolean =>
  response.status === 429 || (response.status === 303 && /[?&]error=limit/.test(response.headers.get("location") ?? ""));

describe("every route that changes data", () => {
  it("is found", () => {
    expect(handlers.length).toBeGreaterThan(25);
  });

  const cookieRoutes = handlers.filter((handler) => !COOKIELESS.has(handler.route));

  it.each(cookieRoutes)("$method /$route refuses another site and a missing origin", async (handler) => {
    for (const headers of [{ origin: "https://evil.example" }, {}, { origin: "null" }]) {
      const body = hugeBody();
      const response = await call(handler, request(handler.route, handler.method, headers as Record<string, string>, body.stream));
      expect(response.status).toBe(403);
      expect(body.state.pulled).toBe(0);
    }
    expect(resolveSession(token)).toBe(userId);
  });

  it.each(handlers)("$method /$route has a rate limit", async (handler) => {
    limiterFull = true;
    const response = await call(handler, request(handler.route, handler.method, { origin: "http://localhost" }, "{}"));
    expect(refusedByLimit(response)).toBe(true);
    expect(resolveSession(token)).toBe(userId);
  });

  it.each(handlers)("$method /$route never reads more than its body limit", async (handler) => {
    const body = hugeBody();
    await call(handler, request(handler.route, handler.method, { origin: "http://localhost" }, body.stream)).catch(() => null);
    expect(body.state.pulled).toBeLessThanOrEqual(LARGEST_BODY + 3 * MB);
  });

  it.each(handlers.filter((handler) => COOKIELESS.has(handler.route)))(
    "$method /$route never reads cookies",
    async (handler) => {
      await call(handler, request(handler.route, handler.method, { origin: "https://evil.example" }, "{}"));
      expect(cookieReads).toBe(0);
    }
  );

  /**
   * What a guest or a signed-out visitor may call. Every other route that changes data needs an
   * account, so a new one is held to that without anyone remembering to list it.
   */
  const OPEN_TO_GUESTS = new Set([
    "POST api/demo",
    "DELETE api/demo",
    "POST api/preferences",
    "DELETE api/account",
    "POST api/account/sign-out",
    "DELETE api/connections",
    "POST api/auth/sign-up",
    "POST api/auth/sign-in",
    "POST api/auth/google",
    "POST api/auth/reset",
    "POST api/auth/reset/request",
  ]);
  const needsAccount = cookieRoutes.filter((handler) => !OPEN_TO_GUESTS.has(`${handler.method} ${handler.route}`));

  /** The consent form says no to a bad request before it asks who is there, so it gets a good one. */
  const consentForm = () =>
    new URLSearchParams({
      response_type: "code",
      client_id: registerClient({ redirect_uris: ["http://localhost/callback"] }).client_id,
      redirect_uri: "http://localhost/callback",
      code_challenge: "a".repeat(43),
      code_challenge_method: "S256",
      decision: "allow",
    }).toString();

  it.each(needsAccount)("$method /$route answers 401 to a guest and to a signed-out visitor", async (handler) => {
    const guest = createSession(createUser());
    for (const session of [guest, null]) {
      jar.clear();
      if (session) jar.set("pfa_session", session);
      const body = handler.route === "api/oauth/authorize" ? consentForm() : "{}";
      const response = await call(handler, request(handler.route, handler.method, { origin: "http://localhost" }, body));
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "sign_in_required" });
    }
  });

  it("has no other way in, such as server actions", () => {
    const sources = (readdirSync(import.meta.dirname, { recursive: true }) as string[]).filter(
      (file) => /\.tsx?$/.test(file) && !file.endsWith(".test.ts")
    );
    for (const file of sources) {
      expect(readFileSync(path.join(import.meta.dirname, file), "utf8"), file).not.toMatch(/^\s*["']use server["']/m);
    }
  });
});
