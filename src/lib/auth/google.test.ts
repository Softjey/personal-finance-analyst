/** The whole round trip against a fake Google, and the ways it can be cheated. */
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as callback } from "@/app/api/auth/google/callback/route";
import { POST as start } from "@/app/api/auth/google/route";
import { createAccount } from "@/lib/dataset/store";
import { getDataset } from "@/lib/dataset";
import { loadDemo } from "@/lib/demo/load";
import { openAppDb } from "@/lib/db";
import { useTempDataDir } from "@/test-utils";
import { readIdToken, googleConfig } from "./google";
import { hashPassword, PARALLEL_HASHES, QUEUED_HASHES } from "./password";
import { createSession, createUser, resolveSession } from "./session";
import { currentUser, jar, ORIGIN, SESSION_COOKIE } from "./test-env";
import { createAccountUser, findByEmail, findUser } from "./users";

vi.mock("next/headers", async () => (await import("./test-env")).cookieMock);

const ISSUER = "https://issuer.test";
const PASSWORD = "correct horse battery";

/** What the fake Google will say, and what it was asked. */
let claims: Record<string, unknown>;
let asked: URL;
let exchanged: URLSearchParams | undefined;

const idToken = (body: object) => `e30.${Buffer.from(JSON.stringify(body)).toString("base64url")}.signature`;

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
  jar.clear();
  claims = {};
  exchanged = undefined;
  vi.stubEnv("GOOGLE_CLIENT_ID", "client-1");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret-1");
  vi.stubEnv("GOOGLE_TEST_ISSUER", ISSUER);
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    expect(String(url)).toBe(`${ISSUER}/token`);
    exchanged = new URLSearchParams(String(init?.body));
    // PKCE, as Google checks it.
    const challenge = createHash("sha256").update(exchanged.get("code_verifier")!).digest("base64url");
    if (challenge !== asked.searchParams.get("code_challenge") || exchanged.get("client_secret") !== "secret-1") {
      return Response.json({ error: "invalid_grant" }, { status: 400 });
    }
    return Response.json({
      id_token: idToken({
        iss: ISSUER,
        aud: "client-1",
        exp: Math.floor(Date.now() / 1000) + 600,
        nonce: asked.searchParams.get("nonce"),
        sub: "google-1",
        email: "Ann@Example.test",
        email_verified: true,
        ...claims,
      }),
    });
  });
});
afterEach(() => {
  temp.cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const leave = async (fields: Record<string, string> = {}, origin = ORIGIN) => {
  const response = await start(
    new Request(`${ORIGIN}/api/auth/google`, {
      method: "POST",
      headers: { host: "app.test", origin, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(fields).toString(),
    })
  );
  const location = response.headers.get("location") ?? "";
  if (location.startsWith(ISSUER)) asked = new URL(location);
  return { status: response.status, location };
};
const comeBack = async (query: Record<string, string> = {}) => {
  const params = new URLSearchParams({ code: "the-code", state: asked.searchParams.get("state")!, ...query });
  const response = await callback(new Request(`${ORIGIN}/api/auth/google/callback?${params}`, { headers: { host: "app.test" } }));
  return response.headers.get("location");
};
const roundTrip = async (fields: Record<string, string> = {}) => {
  await leave(fields);
  return comeBack();
};
const users = () => (openAppDb().prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;
const failed = (error: string, next = "/") => `/sign-in?${new URLSearchParams({ error, next })}`;

describe("leaving for Google", () => {
  it("asks for a code with PKCE, state and nonce", async () => {
    await leave({ next: "/settings" });
    expect(Object.fromEntries(asked.searchParams)).toMatchObject({
      response_type: "code",
      client_id: "client-1",
      redirect_uri: `${ORIGIN}/api/auth/google/callback`,
      scope: "openid email",
      code_challenge_method: "S256",
    });
    expect(asked.search).not.toContain("secret-1");
  });

  it("cannot be started by another site, or when not configured", async () => {
    expect((await leave({}, "https://evil.test")).status).toBe(403);
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "");
    expect((await leave()).location).toBe("/sign-in");
    expect(jar.size).toBe(0);
  });

  it("ignores the fake issuer in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(googleConfig()?.tokenEndpoint).toBe("https://oauth2.googleapis.com/token");
    expect(googleConfig()?.issuers).not.toContain(ISSUER);
  });
});

describe("coming back", () => {
  it("creates an account and goes on to the page asked for", async () => {
    expect(await roundTrip({ next: "/oauth/authorize?client_id=a&state=b" })).toBe("/oauth/authorize?client_id=a&state=b");
    expect(findUser(currentUser()!)).toMatchObject({ email: "ann@example.test", emailVerified: true, passwordHash: null });
    expect(jar.has("pfa_google")).toBe(false);

    const first = currentUser();
    jar.clear();
    claims = { email: "renamed@example.test" };
    await roundTrip();
    expect(currentUser()).toBe(first);
    expect(users()).toBe(1);
  });

  it("turns a guest into the account", async () => {
    const guest = createUser();
    jar.set(SESSION_COOKIE, createSession(guest));
    loadDemo(guest);
    await roundTrip();
    expect(currentUser()).toBe(guest);
    expect(findUser(guest)?.email).toBe("ann@example.test");
  });

  it.each([
    ["another issuer", { iss: "https://accounts.google.com" }],
    ["another app", { aud: "client-2" }],
    ["an expired token", { exp: 1000 }],
    ["another browser's token", { nonce: "stolen" }],
    ["an unverified email", { email_verified: false }],
    ["a missing email", { email: undefined }],
  ])("refuses %s", async (_, wrong) => {
    claims = wrong;
    expect(await roundTrip()).toBe(failed("google_failed"));
    expect(users()).toBe(0);
    expect(currentUser()).toBeNull();
  });

  it("needs the state of this browser's own flow, once", async () => {
    await leave();
    expect(await comeBack({ state: "forged" })).toBe(failed("google_failed"));
    expect(exchanged).toBeUndefined();
    const cookie = jar.get("pfa_google")!;
    jar.clear();
    expect(await comeBack()).toBe(failed("google_failed"));
    jar.set("pfa_google", cookie);
    expect(await comeBack()).toBe("/");
    expect(await comeBack()).toBe(failed("google_failed"));
    expect(users()).toBe(1);
  });

  it("refuses a code Google does not accept", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ error: "invalid_grant" }, { status: 400 }));
    expect(await roundTrip()).toBe(failed("google_failed"));
  });

  it("never joins a password account whose email was not verified", async () => {
    const squatter = createAccountUser(null, { email: "ann@example.test", passwordHash: "x" });
    expect(await roundTrip()).toBe(failed("google_email_taken"));
    expect(currentUser()).toBeNull();
    expect(findUser(squatter)?.googleSub).toBeNull();
  });

  it("lets the owner of the address start over, without seeing the old account", async () => {
    const squatter = createAccountUser(null, { email: "ann@example.test", passwordHash: "x" });
    const session = createSession(squatter);
    createAccount(squatter, { name: "Not yours", currency: "EUR" });
    const guest = createUser();
    jar.set(SESSION_COOKIE, createSession(guest));

    expect(await roundTrip({ replace: "1" })).toBe("/");
    expect(findUser(squatter)).toBeNull();
    expect(resolveSession(session)).toBeNull();
    expect(currentUser()).toBe(guest);
    expect(findUser(guest)).toMatchObject({ email: "ann@example.test", emailVerified: true, passwordHash: null });
    expect((await getDataset(guest)).accounts).toEqual([]);
  });

  it("keeps the old account when a reset link can do the job", async () => {
    vi.stubEnv("RESEND_API_KEY", "key");
    vi.stubEnv("EMAIL_FROM", "a@example.test");
    const squatter = createAccountUser(null, { email: "ann@example.test", passwordHash: "x" });
    expect(await roundTrip({ replace: "1" })).toBe(failed("google_email_taken"));
    expect(findUser(squatter)).not.toBeNull();
  });

  it("never deletes a confirmed account, whatever the form says", async () => {
    const owner = createAccountUser(null, { email: "ann@example.test", passwordHash: "x", emailVerified: true });
    await roundTrip({ replace: "1" });
    expect(currentUser()).toBe(owner);
  });

  it("joins an account whose email is verified", async () => {
    const owner = createAccountUser(null, { email: "ann@example.test", emailVerified: true });
    await roundTrip();
    expect(currentUser()).toBe(owner);
    expect(findUser(owner)?.googleSub).toBe("google-1");
  });

  it("asks before dropping a guest's real data", async () => {
    const owner = createAccountUser(null, { email: "ann@example.test", googleSub: "google-1", emailVerified: true });
    const guest = createUser();
    jar.set(SESSION_COOKIE, createSession(guest));
    createAccount(guest, { name: "Mine", currency: "EUR" });

    expect(await roundTrip({ next: "/chat" })).toBe(failed("guest_data", "/chat"));
    expect(currentUser()).toBe(guest);
    expect(await roundTrip({ next: "/chat", discard: "1" })).toBe("/chat");
    expect(currentUser()).toBe(owner);
    expect(findUser(guest)).toBeNull();
  });

  it("goes back quietly when the visitor cancels", async () => {
    await leave({ next: "/chat" });
    const response = await callback(
      new Request(`${ORIGIN}/api/auth/google/callback?error=access_denied&state=${asked.searchParams.get("state")}`)
    );
    expect(response.headers.get("location")).toBe("/sign-in?next=%2Fchat");
  });
});

describe("linking Google to an account", () => {
  const signedIn = async (email = "me@example.test") => {
    const userId = createAccountUser(null, { email, passwordHash: await hashPassword(PASSWORD) });
    jar.set(SESSION_COOKIE, createSession(userId));
    return userId;
  };

  it("needs the password, so a borrowed session cannot add a way in", async () => {
    const userId = await signedIn();
    expect((await leave({ link: "1" })).location).toBe("/settings?google=password");
    expect((await leave({ link: "1", password: "wrong password!" })).location).toBe("/settings?google=password");
    expect(jar.has("pfa_google")).toBe(false);
    expect(await roundTrip({ link: "1", password: PASSWORD })).toBe("/settings?google=linked");
    expect(findUser(userId)).toMatchObject({ googleSub: "google-1", email: "me@example.test", emailVerified: false });
  });

  it("says the server is busy on the page, not as raw JSON", async () => {
    await signedIn();
    const many = Array.from({ length: PARALLEL_HASHES + QUEUED_HASHES }, () => hashPassword(PASSWORD).catch(() => ""));
    expect((await leave({ link: "1", password: PASSWORD })).location).toBe("/settings?google=busy");
    await Promise.all(many);
  }, 60_000);

  it("does not take a Google account another user has", async () => {
    createAccountUser(null, { email: "other@example.test", googleSub: "google-1" });
    const userId = await signedIn();
    expect(await roundTrip({ link: "1", password: PASSWORD })).toBe("/settings?google=taken");
    expect(findUser(userId)?.googleSub).toBeNull();
  });

  it("applies only to the user who started it", async () => {
    const first = await signedIn();
    await leave({ link: "1", password: PASSWORD });
    const second = await signedIn("second@example.test");
    expect(await comeBack()).toBe(failed("google_failed", "/settings"));
    expect([findUser(first)?.googleSub, findByEmail("second@example.test")?.googleSub, currentUser()]).toEqual([null, null, second]);
  });
});

describe("reading an ID token", () => {
  it("returns nothing for rubbish", () => {
    for (const token of ["", "a.b.c", "nonsense", idToken([1])]) expect(readIdToken(googleConfig()!, token, "n")).toBeNull();
  });
});
