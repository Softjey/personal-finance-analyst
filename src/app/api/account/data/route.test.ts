import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveSession, createSession, createUser } from "@/lib/auth/session";
import { SESSION_COOKIE } from "@/lib/auth";
import { isDeletedChat } from "@/lib/chat/store";
import { openAppDb, openUserDb } from "@/lib/db";
import { userDbPath } from "@/lib/db/paths";
import { getDataset } from "@/lib/dataset";
import { createAccount, getSetting, insertPlanned, insertTransactions, saveCategoryRule, setSetting } from "@/lib/dataset/store";
import { recordChange } from "@/lib/history";
import { createUploadLink, findUploadLink } from "@/lib/import/links";
import { registerClient } from "@/lib/oauth/clients";
import { createCode, exchangeCode, listConnections, verifyBearer } from "@/lib/oauth/tokens";
import { addMemory } from "@/lib/personal/store";
import { createAccountId, useTempDataDir } from "@/test-utils";
import { DELETE } from "./route";

let session: string | undefined;
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === SESSION_COOKIE && session ? { value: session } : undefined) }),
  headers: async () => new Headers(),
}));

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
  session = undefined;
});
afterEach(() => temp.cleanup());

const request = (confirm: unknown, origin = "http://app.test") =>
  new Request("http://app.test/api/account/data", { method: "DELETE", headers: { host: "app.test", origin }, body: JSON.stringify({ confirm }) });

/** Something in every table of the user's database. */
const fill = (userId: string) => {
  const account = createAccount(userId, { name: "Фірма", currency: "UAH", kind: "Business", balance: 10, balanceDate: "2026-03-01" });
  insertTransactions(userId, [{ accountId: account, date: "2026-02-01", description: "SECRET-SHOP", amount: -10, category: "Groceries" }]);
  insertPlanned(userId, [{ accountId: account, date: "2026-04-01", description: "Оренда", amount: -500 }]);
  saveCategoryRule(userId, "SECRET-SHOP", "Shopping");
  addMemory(userId, ["SECRET-MEMORY"], "user");
  setSetting(userId, "displayCurrency", "UAH");
  setSetting(userId, "hiddenRegular", ["landlord"]);
  recordChange(userId, { source: "ui", action: "save" }, () => setSetting(userId, "hiddenRegular", ["other"]));
  const db = openUserDb(userId);
  db.prepare("INSERT INTO recipes (id, fingerprint, name, code, created_at) VALUES ('r1', 'fp', 'Bank', 'x', 1)").run();
  db.prepare("INSERT INTO chats VALUES ('c1', 'SECRET-CHAT', 1, 2)").run();
  db.prepare("INSERT INTO messages VALUES ('m1', 'c1', 'user', 'SECRET-CHAT', 1)").run();
  db.prepare("INSERT INTO import_drafts (id, data, created_at, updated_at) VALUES ('d1', 'SECRET-DRAFT', 1, 1)").run();
  db.prepare("INSERT INTO uploads (id, name, format, rows, text, fingerprint, row_count, created_at, expires_at) VALUES ('u1', 'x.csv', 'csv', '[]', 'SECRET-UPLOAD', 'fp', 1, 1, 2)").run();
};

/** A connected assistant, as the OAuth flow makes it. */
const connect = (userId: string) => {
  const redirectUri = "http://localhost/callback";
  const clientId = registerClient({ redirect_uris: [redirectUri] }).client_id;
  const verifier = "a".repeat(43);
  const codeChallenge = createHash("sha256").update(verifier).digest("base64url");
  const code = createCode({ userId, lang: "uk", clientId, codeChallenge, redirectUri, resource: "r" });
  return exchangeCode({ code, clientId, redirectUri, codeVerifier: verifier }).access_token;
};

describe("DELETE /api/account/data", () => {
  it("needs the same origin, the typed word and an account", async () => {
    const userId = createAccountId();
    fill(userId);
    session = createSession(userId);
    expect((await DELETE(request("ВИДАЛИТИ", "http://evil.test"))).status).toBe(403);
    expect((await DELETE(request("delete everything"))).status).toBe(400);
    expect((await DELETE(request(undefined))).status).toBe(400);
    session = createSession(createUser());
    expect((await DELETE(request("ВИДАЛИТИ"))).status).toBe(401);
    session = undefined;
    expect((await DELETE(request("ВИДАЛИТИ"))).status).toBe(401);
    expect((await getDataset(userId)).accounts).toHaveLength(1);
  });

  it.each(["ВИДАЛИТИ", "delete", "USUŃ"])("accepts %s", async (word) => {
    session = createSession(createAccountId());
    expect((await DELETE(request(word))).status).toBe(200);
  });

  it("keeps the account, the sign-in and the assistant connections and deletes all data", async () => {
    const userId = createAccountId();
    const other = createAccountId();
    fill(userId);
    fill(other);
    const token = connect(userId);
    const link = createUploadLink(userId);
    const user = () => openAppDb().prepare("SELECT id, email, password_hash, google_sub, created_at FROM users WHERE id = ?").get(userId);
    const before = user();
    session = createSession(userId);

    expect((await DELETE(request("ВИДАЛИТИ"))).status).toBe(200);

    expect(user()).toEqual(before);
    expect(resolveSession(session)).toBe(userId);
    expect(verifyBearer(token, "r")).toBeTruthy();
    expect(listConnections(userId)).toHaveLength(1);
    expect(findUploadLink(link)).toBeNull();

    const db = openUserDb(userId);
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite%'").all() as { name: string }[]).map((row) => row.name);
    const counts = Object.fromEntries(tables.map((name) => [name, (db.prepare(`SELECT COUNT(*) AS n FROM "${name}"`).get() as { n: number }).n]));
    expect(Object.entries(counts).filter(([name, n]) => n > 0 && name !== "deleted_chats" && name !== "settings")).toEqual([]);
    expect(getSetting(userId, "hiddenRegular")).toBeNull();
    expect(getSetting(userId, "displayCurrency")).toBe("UAH");
    // The split stays on for someone who had a business account.
    expect(getSetting(userId, "hasBusiness")).toBe(true);
    expect(isDeletedChat(userId, "c1")).toBe(true);
    expect(readFileSync(userDbPath(userId)).includes("SECRET")).toBe(false);
    // Nobody else is touched.
    expect((await getDataset(other)).accounts).toHaveLength(1);
  });
});
