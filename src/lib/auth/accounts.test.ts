import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as changePassword } from "@/app/api/auth/password/route";
import { POST as signIn } from "@/app/api/auth/sign-in/route";
import { POST as signUp } from "@/app/api/auth/sign-up/route";

import { createAccount } from "@/lib/dataset/store";
import { getDataset } from "@/lib/dataset";
import { openAppDb, openUserDb } from "@/lib/db";
import { loadDemo } from "@/lib/demo/load";
import { createPersonalToken, verifyBearer } from "@/lib/oauth/tokens";
import { useTempDataDir } from "@/test-utils";
import { createSession, createUser, resolveSession } from "./session";
import { answer, currentUser, jar, post, SESSION_COOKIE } from "./test-env";
import { createReset, findByEmail, findUser, resetIsValid } from "./users";

vi.mock("next/headers", async () => (await import("./test-env")).cookieMock);

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
  jar.clear();
  vi.stubEnv("TRUSTED_IP_HEADER", "x-real-ip");
});
afterEach(() => {
  temp.cleanup();
  vi.unstubAllEnvs();
});

const PASSWORD = "correct horse battery";
const register = (email = "ann@example.test", password = PASSWORD) => signUp(post("/api/auth/sign-up", { email, password }));
const login = (email: string, password = PASSWORD, extra: object = {}, ip?: string) =>
  signIn(post("/api/auth/sign-in", { email, password, ...extra }, ip ? { ip } : {}));
const users = () => (openAppDb().prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;
const guest = () => {
  const userId = createUser();
  jar.set(SESSION_COOKIE, createSession(userId));
  return userId;
};

describe("sign up", () => {
  it("creates an account, storing neither the password nor the session token", async () => {
    expect((await register(" Ann@Example.TEST ")).status).toBe(200);
    const userId = currentUser()!;
    expect(findUser(userId)).toMatchObject({ email: "ann@example.test", emailVerified: false });
    const stored = JSON.stringify([
      openAppDb().prepare("SELECT * FROM users").all(),
      openAppDb().prepare("SELECT * FROM sessions").all(),
      openAppDb().prepare("SELECT * FROM rate_limits").all(),
    ]);
    for (const secret of [PASSWORD, jar.get(SESSION_COOKIE)!]) expect(stored).not.toContain(secret);
  });

  it("keeps the guest's id and data, and signs out the guest's other browsers", async () => {
    const userId = guest();
    const elsewhere = createSession(userId);
    const before = jar.get(SESSION_COOKIE)!;
    createAccount(userId, { name: "Kept", currency: "EUR" });

    expect((await register()).status).toBe(200);

    expect(currentUser()).toBe(userId);
    expect(jar.get(SESSION_COOKIE)).not.toBe(before);
    expect(resolveSession(before)).toBeNull();
    expect(resolveSession(elsewhere)).toBeNull();
    expect((await getDataset(userId)).accounts.map((account) => account.accountAlias)).toEqual(["Kept"]);
    expect(users()).toBe(1);
  });

  it("says why it refuses", async () => {
    expect(await answer(register("not-an-email"))).toEqual([400, "invalid_email"]);
    expect(await answer(register("ann@example.test", "123456789"))).toEqual([400, "weak_password"]);
    expect(await answer(register("ann@example.test", "x".repeat(201)))).toEqual([400, "weak_password"]);
    expect(users()).toBe(0);
    await register();
    expect(await answer(register("bob@example.test"))).toEqual([409, "already_signed_in"]);
    jar.clear();
    expect(await answer(register("ANN@example.test"))).toEqual([409, "email_taken"]);
    expect(users()).toBe(1);
  });

  it("gives one email to one account, even when asked twice at once", async () => {
    const results = await Promise.all([register(), register()]);
    expect(results.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(users()).toBe(1);
    expect(() => openAppDb().prepare("INSERT INTO users (id, created_at, email) VALUES ('x', 1, 'ANN@EXAMPLE.TEST')").run()).toThrow(
      /UNIQUE/
    );
  });
});

describe("sign in", () => {
  const account = async () => {
    await register();
    const userId = currentUser()!;
    jar.clear();
    return userId;
  };

  it("starts a new session each time", async () => {
    const userId = await account();
    expect((await login("Ann@example.test")).status).toBe(200);
    const first = jar.get(SESSION_COOKIE)!;
    expect((await login("ann@example.test")).status).toBe(200);
    expect(jar.get(SESSION_COOKIE)).not.toBe(first);
    expect(resolveSession(first)).toBeNull();
    expect(currentUser()).toBe(userId);
  });

  it("answers the same for an unknown email, a wrong password and an account without one", async () => {
    await account();
    openAppDb().prepare("INSERT INTO users (id, created_at, email, google_sub) VALUES (?, 1, 'g@example.test', 's')").run("a".repeat(32));
    for (const [email, password] of [
      ["nobody@example.test", PASSWORD],
      ["ann@example.test", "wrong password!"],
      ["g@example.test", PASSWORD],
    ]) {
      expect(await answer(login(email, password)), email).toEqual([401, "wrong_credentials"]);
    }
    expect(jar.size).toBe(0);
  });

  it("does not let a stranger's wrong passwords lock the owner out", async () => {
    await account();
    for (let index = 0; index < 11; index += 1) await login("ann@example.test", "wrong password!", {}, "203.0.113.1");
    expect(await answer(login("ann@example.test", PASSWORD, {}, "203.0.113.1"))).toEqual([429, "rate_limited"]);
    expect((await login("ann@example.test", PASSWORD, {}, "203.0.113.2")).status).toBe(200);
  });

  it("still limits attempts per email, from all addresses together", async () => {
    await account();
    for (let index = 0; index < 100; index += 1) await login("ann@example.test", "wrong password!", {}, `203.0.113.${index}`);
    expect(await answer(login("ann@example.test", PASSWORD, {}, "203.0.113.200"))).toEqual([429, "rate_limited"]);
    expect(jar.size).toBe(0);
  }, 60_000);

  it("limits attempts per address, whatever the email", async () => {
    for (let index = 0; index < 30; index += 1) await login(`a${index}@example.test`);
    expect(await answer(login("other@example.test"))).toEqual([429, "rate_limited"]);
  });

  it("drops a guest that holds only the demo", async () => {
    const userId = await account();
    const visitor = guest();
    loadDemo(visitor);
    expect((await login("ann@example.test")).status).toBe(200);
    expect(currentUser()).toBe(userId);
    expect(findUser(visitor)).toBeNull();
    expect(() => openUserDb(visitor)).toThrow("Unknown user");
  });

  it("asks before dropping a guest that holds real data", async () => {
    const userId = await account();
    const visitor = guest();
    createAccount(visitor, { name: "Mine", currency: "EUR" });

    expect(await answer(login("ann@example.test"))).toEqual([409, "confirm_guest_data"]);
    expect(currentUser()).toBe(visitor);
    // The warning is no password oracle: a wrong one still says only that.
    expect(await answer(login("ann@example.test", "wrong password!"))).toEqual([401, "wrong_credentials"]);

    expect((await login("ann@example.test", PASSWORD, { discardGuest: true })).status).toBe(200);
    expect(currentUser()).toBe(userId);
    expect(findUser(visitor)).toBeNull();
  });

  it("never deletes another account", async () => {
    await account();
    await register("bob@example.test");
    const bob = currentUser()!;
    createAccount(bob, { name: "Bob's", currency: "EUR" });
    expect((await login("ann@example.test", PASSWORD, { discardGuest: true })).status).toBe(200);
    expect(findUser(bob)).not.toBeNull();
  });
});

describe("change password", () => {
  const change = (body: object) => changePassword(post("/api/auth/password", body));
  const NEXT = "another long password";

  it("needs the current one, then signs out the rest and cuts off links and assistants", async () => {
    await register();
    const userId = currentUser()!;
    const elsewhere = createSession(userId);
    const reset = createReset(userId);
    const { token } = createPersonalToken({ userId, scopes: ["read"], lang: "en", label: "x" });

    expect(await answer(change({ password: NEXT }))).toEqual([403, "wrong_password"]);
    expect(await answer(change({ current: "wrong password!", password: NEXT }))).toEqual([403, "wrong_password"]);
    expect(await answer(change({ current: PASSWORD, password: "short" }))).toEqual([400, "weak_password"]);
    expect(resolveSession(elsewhere)).toBe(userId);

    expect((await change({ current: PASSWORD, password: NEXT })).status).toBe(200);
    expect(currentUser()).toBe(userId);
    expect(resolveSession(elsewhere)).toBeNull();
    expect(resetIsValid(reset)).toBe(false);
    expect(verifyBearer(token, "r")).toBeNull();
    jar.clear();
    expect((await login("ann@example.test")).status).toBe(401);
    expect((await login("ann@example.test", NEXT)).status).toBe(200);
  });

  it("unlinks a Google account that whoever knew the old password may have added", async () => {
    await register();
    const userId = currentUser()!;
    openAppDb().prepare("UPDATE users SET google_sub = 'intruder' WHERE id = ?").run(userId);
    expect((await change({ current: PASSWORD, password: NEXT })).status).toBe(200);
    expect(findUser(userId)?.googleSub).toBeNull();
  });

  it("sets the first password of an account without one, keeping assistants", async () => {
    const userId = guest();
    openAppDb().prepare("UPDATE users SET email = 'g@example.test', google_sub = 's' WHERE id = ?").run(userId);
    const { token } = createPersonalToken({ userId, scopes: ["read"], lang: "en", label: "x" });
    expect((await change({ password: NEXT })).status).toBe(200);
    expect(findByEmail("g@example.test")?.passwordHash).toMatch(/^scrypt\$/);
    expect(verifyBearer(token, "r")).not.toBeNull();
    expect(findByEmail("g@example.test")?.googleSub).toBe("s");
  });

  it("limits guesses of the current password", async () => {
    await register();
    for (let index = 0; index < 10; index += 1) await change({ current: "wrong password!", password: NEXT });
    expect((await change({ current: PASSWORD, password: NEXT })).status).toBe(429);
  });
});

