import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSession, createUser, deleteUser } from "@/lib/auth/session";
import { createReset } from "@/lib/auth/users";
import { createAccount, insertTransactions, saveCategoryRule, setSetting } from "@/lib/dataset/store";
import { useTempDataDir } from "@/test-utils";
import { openAppDb, openUserDb } from "./index";

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => void (temp = useTempDataDir()));
afterEach(() => temp.cleanup());

const seed = (userId: string) => {
  const accountId = createAccount(userId, { name: "Main", currency: "EUR" });
  insertTransactions(userId, [{ accountId, date: "2026-01-05", description: "Shop", amount: -5, category: "Shopping" }]);
  return accountId;
};
const count = (userId: string) =>
  (openUserDb(userId).prepare("SELECT COUNT(*) AS n FROM transactions").get() as { n: number }).n;

describe("user isolation", () => {
  it("keeps one user's rows out of the other's database", () => {
    const first = createUser();
    const second = createUser();
    const firstAccount = seed(first);
    expect(count(first)).toBe(1);
    expect(count(second)).toBe(0);
    expect(() =>
      insertTransactions(second, [{ accountId: firstAccount, date: "2026-01-05", description: "x", amount: 1, category: "Income" }])
    ).toThrow();
  });

  it.each(["", "../app", "..%2Fapp", "a/../../b", "ABCDEF0123456789ABCDEF0123456789", "0".repeat(31), `${"0".repeat(32)}\n`])(
    "rejects the id %j",
    (id) => {
      expect(() => openUserDb(id)).toThrow("Invalid user id");
      expect(() => deleteUser(id)).toThrow("Invalid user id");
    }
  );

  it("does not create a database for a user that does not exist", () => {
    expect(() => openUserDb("0".repeat(32))).toThrow("Unknown user");
    expect(existsSync(path.join(temp.dir, "users", `${"0".repeat(32)}.db`))).toBe(false);
  });
});

describe("account deletion", () => {
  it("leaves no file and no app.db row behind", () => {
    const userId = createUser();
    const other = createUser();
    seed(userId);
    seed(other);
    setSetting(userId, "k", 1);
    saveCategoryRule(userId, "shop", "Shopping");
    createSession(userId);
    createReset(userId);
    const app = openAppDb();
    app.prepare("INSERT INTO ai_usage (user_id, created_at) VALUES (?, 1)").run(userId);
    app.prepare("INSERT INTO rate_limits (key, user_id, count, expires_at) VALUES ('k', ?, 1, 1)").run(userId);

    deleteUser(userId);

    expect(readdirSync(path.join(temp.dir, "users")).filter((file) => file.startsWith(userId))).toEqual([]);
    for (const table of ["sessions", "ai_usage", "rate_limits", "oauth_tokens", "oauth_codes", "password_resets"]) {
      expect(app.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`).get(userId)).toEqual({ n: 0 });
    }
    expect(app.prepare("SELECT COUNT(*) AS n FROM users WHERE id = ?").get(userId)).toEqual({ n: 0 });
    expect(() => openUserDb(userId)).toThrow("Unknown user");
    expect(count(other)).toBe(1);
  });
});
