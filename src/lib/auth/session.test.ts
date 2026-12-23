import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openAppDb } from "@/lib/db";
import { useTempDataDir } from "@/test-utils";
import { requireSameOrigin } from "./origin";
import {
  createSession,
  createUser,
  findUserByAccessKey,
  regenerateAccessKey,
  resolveSession,
  SESSION_TTL_MS,
} from "./session";

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => void (temp = useTempDataDir()));
afterEach(() => temp.cleanup());

describe("sessions", () => {
  it("resolves a valid token until it expires, and stores only its hash", () => {
    const userId = createUser();
    const token = createSession(userId, 1000);
    expect(resolveSession(token, 2000)).toBe(userId);
    expect(resolveSession(token, 1000 + SESSION_TTL_MS)).toBeNull();
    expect(resolveSession("nope")).toBeNull();
    expect(resolveSession(undefined)).toBeNull();
    expect(JSON.stringify(openAppDb().prepare("SELECT * FROM sessions").all())).not.toContain(token);
  });
});

describe("access key", () => {
  it("restores the account and stops working once regenerated", () => {
    const userId = createUser();
    const first = regenerateAccessKey(userId);
    expect(findUserByAccessKey(` ${first} `)).toBe(userId);
    const second = regenerateAccessKey(userId);
    expect(findUserByAccessKey(first)).toBeNull();
    expect(findUserByAccessKey(second)).toBe(userId);
    expect(findUserByAccessKey("")).toBeNull();
    expect(JSON.stringify(openAppDb().prepare("SELECT * FROM users").all())).not.toContain(second);
  });
});

describe("origin check", () => {
  const request = (origin?: string) =>
    new Request("http://app.test/api/demo", { method: "POST", headers: { host: "app.test", ...(origin ? { origin } : {}) } });

  it("accepts this site and rejects others or none", () => {
    expect(requireSameOrigin(request("https://app.test"))).toBeNull();
    for (const origin of ["https://evil.test", "null", undefined]) expect(requireSameOrigin(request(origin))?.status).toBe(403);
  });
});
