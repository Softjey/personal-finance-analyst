/** A server that ran before accounts existed: its users, sessions and data must survive. */
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getDataset } from "@/lib/dataset";
import { createAccount } from "@/lib/dataset/store";
import { closeAll, openAppDb, openUserDb } from "@/lib/db";
import { APP_MIGRATIONS } from "@/lib/db/migrations";
import { openDatabase } from "@/lib/db/sqlite";
import { verifyBearer } from "@/lib/oauth/tokens";
import { useTempDataDir } from "@/test-utils";
import { hashSecret, resolveSession } from "./session";
import { createAccountUser, findUser } from "./users";

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => void (temp = useTempDataDir()));
afterEach(() => temp.cleanup());

const ID = "0123456789abcdef0123456789abcdef";

describe("upgrade from the previous schema", () => {
  it("keeps users as guests, with their sessions, data and connections", async () => {
    const old = openDatabase(path.join(temp.dir, "app.db"), APP_MIGRATIONS.slice(0, 1));
    const now = Date.now();
    old.prepare("INSERT INTO users (id, created_at, access_key_hash, last_seen_at) VALUES (?, ?, 'key-hash', ?)").run(ID, now, now);
    old.prepare("INSERT INTO sessions VALUES (?, ?, ?, ?)").run(hashSecret("old-session"), ID, now, now + 1_000_000);
    old.prepare(
      "INSERT INTO oauth_tokens (token_hash, grant_id, kind, user_id, scopes, lang, created_at) VALUES (?, 'g', 'personal', ?, 'read', 'en', ?)"
    ).run(hashSecret("old-token"), ID, now);
    old.close();

    expect(resolveSession("old-session")).toBe(ID);
    expect(openAppDb().prepare("PRAGMA user_version").get()).toEqual({ user_version: APP_MIGRATIONS.length });
    expect(findUser(ID)).toEqual({ id: ID, email: null, passwordHash: null, googleSub: null, emailVerified: false });
    createAccount(ID, { name: "Old data", currency: "EUR" });
    expect(createAccountUser(ID, { email: "old@example.test" })).toBe(ID);
    expect((await getDataset(ID)).accounts).toHaveLength(1);
    expect(verifyBearer("old-token", "r")).not.toBeNull();

    closeAll();
    expect(resolveSession("old-session")).toBe(ID);
    expect(openUserDb(ID)).toBeDefined();
  });
});
