import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NEW_USERS_PER_HOUR } from "@/lib/auth";
import { openAppDb } from "@/lib/db";
import { useTempDataDir } from "@/test-utils";
import { POST as preferences } from "../preferences/route";
import { POST as demo } from "./route";

let ip = "203.0.113.7";
// Every request is a new visitor: no session cookie.
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => {} }),
  headers: async () => new Headers({ "x-real-ip": ip }),
}));

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
  vi.stubEnv("TRUSTED_IP_HEADER", "x-real-ip");
  ip = "203.0.113.7";
});
afterEach(() => {
  temp.cleanup();
  vi.unstubAllEnvs();
});

const request = (path: string, body?: unknown) =>
  new Request(`http://app.test/api/${path}`, {
    method: "POST",
    headers: { host: "app.test", origin: "http://app.test", "x-real-ip": ip },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
const setCurrency = () => preferences(request("preferences", { displayCurrency: "EUR" }));
const users = () => (openAppDb().prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;

describe("guests", () => {
  it("are created by the demo alone, a bounded number per address", async () => {
    expect((await setCurrency()).status).toBe(401);
    expect(users()).toBe(0);
    for (let index = 0; index < NEW_USERS_PER_HOUR; index += 1) expect((await demo(request("demo"))).status).toBe(200);
    const refused = await demo(request("demo"));
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(users()).toBe(NEW_USERS_PER_HOUR);
    ip = "203.0.113.8";
    expect((await demo(request("demo"))).status).toBe(200);
  });

  it("cannot hammer a route either, and the address is not stored", async () => {
    let status = 200;
    for (let index = 0; index < 61; index += 1) status = (await preferences(request("preferences", {}))).status;
    expect(status).toBe(429);
    expect(JSON.stringify(openAppDb().prepare("SELECT * FROM rate_limits").all())).not.toContain(ip);
  });
});
