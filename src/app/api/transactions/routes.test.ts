import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NEW_USERS_PER_HOUR } from "@/lib/auth";
import { getDataset } from "@/lib/dataset";
import { loadDemo } from "@/lib/demo/load";
import { useTempDataDir } from "@/test-utils";
import { POST as createAccountRoute } from "../accounts/route";
import { DELETE as deleteRoute, POST as addRoute } from "./route";
import { POST as undoRoute } from "./undo/route";

const jar = new Map<string, string>();
const sent = new Headers();
vi.mock("next/headers", () => ({
  headers: async () => sent,
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
  jar.clear();
});
afterEach(() => temp.cleanup());

const call = async (handler: (request: Request) => Promise<Response>, body: unknown, origin = "http://app.test") => {
  const response = await handler(
    new Request("http://app.test/api", {
      method: "POST",
      headers: { origin, host: "app.test" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    })
  );
  return { ...((await response.json()) as Record<string, string>), status: response.status } as Record<string, string> & { status: number };
};

const account = { name: "Cash", currency: "eur", type: "cash", balance: 100 };

describe("edit routes", () => {
  it("refuse other origins and bad bodies without creating a user", async () => {
    expect((await call(createAccountRoute, account, "http://evil.test")).status).toBe(403);
    expect((await call(createAccountRoute, "{nonsense")).status).toBe(400);
    expect((await call(createAccountRoute, { ...account, currency: "EURO" })).status).toBe(400);
    expect((await call(deleteRoute, { ids: ["x"] })).status).toBe(404);
    expect(jar.size).toBe(0);
  });

  it("add, delete and undo for the signed-in user only", async () => {
    const { id: accountId } = await call(createAccountRoute, account);
    const owner = new Map(jar);
    const { id } = await call(addRoute, { accountId, date: "2026-03-01", amount: -30, description: "Market" });
    const { undo } = await call(deleteRoute, { ids: [id] });

    jar.clear();
    await call(createAccountRoute, account);
    expect((await call(deleteRoute, { ids: [id] })).status).toBe(404);
    expect((await call(undoRoute, { token: undo })).status).toBe(404);

    jar.clear();
    owner.forEach((value, key) => jar.set(key, value));
    expect((await call(undoRoute, { token: undo })).status).toBe(200);
  });

  it("limits new users per address with a clean 429", async () => {
    vi.stubEnv("TRUSTED_IP_HEADER", "x-real-ip");
    sent.set("x-real-ip", "203.0.113.7");
    try {
      for (let i = 0; i < NEW_USERS_PER_HOUR; i++) {
        jar.clear();
        expect((await call(createAccountRoute, account)).status).toBe(200);
      }
      jar.clear();
      expect(await call(createAccountRoute, account)).toMatchObject({ status: 429, error: "rate_limited" });
      expect(jar.size).toBe(0);
    } finally {
      sent.delete("x-real-ip");
      vi.unstubAllEnvs();
    }
  });

  it("refuses a currency the app cannot convert", async () => {
    expect((await call(createAccountRoute, { ...account, currency: "XYZ" })).status).toBe(400);
  });

  it("asks before replacing demo data", async () => {
    await call(createAccountRoute, account);
    const { resolveSession } = await import("@/lib/auth/session");
    const userId = resolveSession([...jar.values()][0])!;
    loadDemo(userId, "2026-03-31");
    expect(await call(createAccountRoute, account)).toMatchObject({ status: 409, error: "demo_data" });
    expect((await call(createAccountRoute, { ...account, clearDemo: true })).status).toBe(200);
    expect((await getDataset(userId)).isDemo).toBe(false);
  });
});
