import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as requestReset } from "@/app/api/auth/reset/request/route";
import { POST as reset } from "@/app/api/auth/reset/route";
import { openAppDb } from "@/lib/db";
import { createPersonalToken, verifyBearer } from "@/lib/oauth/tokens";
import { useTempDataDir } from "@/test-utils";
import { verifyPassword } from "./password";
import { createSession, resolveSession } from "./session";
import { answer, post } from "./test-env";
import { createAccountUser, createReset, findUser, linkGoogle, RESET_TTL_MS, resetPassword } from "./users";

vi.mock("next/headers", async () => (await import("./test-env")).cookieMock);

let temp: ReturnType<typeof useTempDataDir>;
const sent: { to: string[]; text: string; subject: string }[] = [];
const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
  expect(String(url)).toBe("https://api.resend.com/emails");
  expect(new Headers(init?.headers).get("authorization")).toBe("Bearer test-resend-key");
  sent.push(JSON.parse(String(init?.body)));
  return Response.json({ id: "1" });
});

beforeEach(() => {
  temp = useTempDataDir();
  sent.length = 0;
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("TRUSTED_IP_HEADER", "x-real-ip");
  vi.stubEnv("RESEND_API_KEY", "test-resend-key");
  vi.stubEnv("EMAIL_FROM", "Finance <no-reply@example.test>");
  vi.stubEnv("APP_URL", "https://finance.example.test");
});
afterEach(() => {
  temp.cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const ask = (email: string, extra = {}) => requestReset(post("/api/auth/reset/request", { email, lang: "en" }, extra));
const use = (token: string, password = "a brand new password") => reset(post("/api/auth/reset", { token, password }));
const tokenOf = (text: string) => /#reset=([\w-]+)/.exec(text)![1];

describe("asking for a reset link", () => {
  it("answers the same with and without an account, and mails only the owner", async () => {
    createAccountUser(null, { email: "ann@example.test" });
    const known = await ask("ANN@example.test");
    const unknown = await ask("nobody@example.test");
    expect([known.status, await known.json()]).toEqual([unknown.status, await unknown.json()]);
    expect(sent.map((mail) => mail.to)).toEqual([["ann@example.test"]]);
    expect(JSON.stringify(openAppDb().prepare("SELECT * FROM password_resets").all())).not.toContain(tokenOf(sent[0].text));
  });

  it("builds the link from APP_URL, never from what the request claims", async () => {
    createAccountUser(null, { email: "ann@example.test" });
    const forged = new Request("http://evil.test/api/auth/reset/request", {
      method: "POST",
      headers: { host: "evil.test", origin: "http://evil.test", "x-forwarded-host": "evil.test" },
      body: JSON.stringify({ email: "ann@example.test", lang: "uk" }),
    });
    await requestReset(forged);
    expect(sent[0].text).toContain("https://finance.example.test/sign-in#reset=");
    expect(sent[0].text).not.toContain("evil");
  });

  it("is not offered without mail settings, or in production without APP_URL", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    expect(await answer(ask("ann@example.test"))).toEqual([404, "reset_unavailable"]);
    vi.stubEnv("RESEND_API_KEY", "test-resend-key");
    vi.stubEnv("APP_URL", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(await answer(ask("ann@example.test"))).toEqual([404, "reset_unavailable"]);
  });

  it("is limited per email from any address", async () => {
    createAccountUser(null, { email: "ann@example.test" });
    for (let index = 0; index < 3; index += 1) await ask("ann@example.test", { ip: `203.0.113.${index}` });
    expect((await ask("ann@example.test", { ip: "203.0.113.50" })).status).toBe(429);
    expect(sent).toHaveLength(3);
  });

  it("logs no address or link when the mail service fails", async () => {
    createAccountUser(null, { email: "ann@example.test" });
    fetchMock.mockImplementationOnce(async () => Response.json({ message: "ann@example.test is blocked" }, { status: 422 }));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await ask("ann@example.test")).status).toBe(200);
    await vi.waitFor(() => expect(log).toHaveBeenCalled());
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/ann@|#reset=/);
    log.mockRestore();
  });
});

describe("using a reset link", () => {
  it("works once, signs everyone out and cuts off assistants and Google", async () => {
    const userId = createAccountUser(null, { email: "ann@example.test", passwordHash: "scrypt$2$1$1$AA$AA" });
    linkGoogle(userId, "someone-elses-google", "other@example.test");
    const session = createSession(userId);
    const { token: assistant } = createPersonalToken({ userId, scopes: ["read"], lang: "en", label: "x" });
    const link = createReset(userId);

    expect(await answer(use(link, "short"))).toEqual([400, "weak_password"]);
    expect((await use(link)).status).toBe(200);
    expect(await answer(use(link, "yet another password"))).toEqual([400, "invalid_token"]);

    const user = findUser(userId)!;
    expect(user).toMatchObject({ emailVerified: true, googleSub: null });
    expect(await verifyPassword("a brand new password", user.passwordHash)).toBe(true);
    expect(resolveSession(session)).toBeNull();
    expect(verifyBearer(assistant, "r")).toBeNull();
  });

  it("expires after half an hour, and a newer link replaces the older", async () => {
    const userId = createAccountUser(null, { email: "ann@example.test" });
    const old = createReset(userId, 1000);
    expect(resetPassword(old, "h", 1000 + RESET_TTL_MS)).toBe(false);
    const first = createReset(userId);
    const second = createReset(userId);
    expect(await answer(use(first))).toEqual([400, "invalid_token"]);
    expect((await use(second)).status).toBe(200);
  });
});
