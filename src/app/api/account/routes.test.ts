import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE } from "@/lib/auth";
import { createSession, createUser } from "@/lib/auth/session";
import { openAppDb } from "@/lib/db";
import { createAccount } from "@/lib/dataset/store";
import { createAccountId, useTempDataDir } from "@/test-utils";
import { GET as exportRoute } from "./export/route";
import { POST as importRoute } from "./import/route";
import { DELETE as deleteRoute } from "./route";
import { POST as signOutRoute } from "./sign-out/route";

let session: string | undefined;
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === SESSION_COOKIE && session ? { value: session } : undefined),
    set: (_: string, value: string) => void (session = value),
    delete: () => void (session = undefined),
  }),
  headers: async () => new Headers(),
}));

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
  vi.stubEnv("TRUSTED_IP_HEADER", "x-real-ip");
  session = undefined;
});
afterEach(() => {
  temp.cleanup();
  vi.unstubAllEnvs();
});

const request = (body?: unknown, { origin = "http://app.test", ip = "203.0.113.7", method = "POST" } = {}) =>
  new Request("http://app.test/api/account", {
    method,
    headers: { host: "app.test", origin, "x-real-ip": ip },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });

/** An account with one real bank account. */
const withData = () => {
  const userId = createAccountId();
  createAccount(userId, { name: "Test", currency: "EUR" });
  return userId;
};
const users = () => (openAppDb().prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;

describe("state-changing routes", () => {
  it("refuse other origins", async () => {
    const foreign = () => request({ confirm: "delete", key: "x" }, { origin: "http://evil.test" });
    for (const route of [signOutRoute, importRoute, deleteRoute]) {
      expect((await route(foreign())).status).toBe(403);
    }
    expect(users()).toBe(0);
  });
});

describe("export, import and delete", () => {
  it("serve one account from data to nothing", async () => {
    expect((await exportRoute(new Request("http://app.test/api/account/export"))).status).toBe(404);

    session = createSession(withData());
    const file = await (await exportRoute(new Request("http://app.test/api/account/export"))).text();
    expect((await importRoute(request(file))).status).toBe(409);

    // A guest still exports and deletes, but loading data needs an account.
    session = createSession(createUser());
    expect((await exportRoute(new Request("http://app.test/api/account/export"))).status).toBe(200);
    expect((await importRoute(request(file))).status).toBe(401);
    expect((await deleteRoute(request({ confirm: "delete" }, { method: "DELETE" }))).status).toBe(200);
    expect(users()).toBe(1);

    session = createSession(createAccountId());
    expect((await importRoute(request("{}"))).status).toBe(400);
    const imported = await importRoute(request(file));
    expect(await imported.json()).toEqual({ ok: true, accounts: 1, transactions: 0 });

    expect((await deleteRoute(request({}, { method: "DELETE" }))).status).toBe(400);
    expect(users()).toBe(2);
    expect((await deleteRoute(request({ confirm: "delete" }, { method: "DELETE" }))).status).toBe(200);
    expect(users()).toBe(1);
    expect(session).toBeUndefined();
  });

  it("refuses an oversized file without reading it all", async () => {
    session = createSession(createAccountId());
    const huge = new Request("http://app.test/api/account/import", {
      method: "POST",
      headers: { host: "app.test", origin: "http://app.test", "content-length": String(60 * 1024 * 1024) },
      body: "{}",
    });
    expect((await importRoute(huge)).status).toBe(413);
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        controller.enqueue(new Uint8Array(1024 * 1024));
      },
    });
    const init = { method: "POST", headers: { host: "app.test", origin: "http://app.test" }, body: endless, duplex: "half" };
    expect((await importRoute(new Request("http://app.test/api/account/import", init))).status).toBe(413);
    expect(sent).toBeLessThan(60);
  });
});
