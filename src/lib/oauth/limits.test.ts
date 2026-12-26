/** Abuse and bookkeeping: what one visitor can make app.db grow to, and what the user sees about a connection. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUser, deleteUser } from "@/lib/auth/session";
import { openAppDb } from "@/lib/db";
import { useTempDataDir } from "@/test-utils";
import { cleanName, cleanupOAuth, getClient, isKnownAssistant, MAX_UNUSED_CLIENTS, registerClient, UNUSED_CLIENT_TTL_MS } from "./clients";
import {
  createCode,
  createPersonalToken,
  exchangeCode,
  listConnections,
  MAX_CODES_PER_USER,
  MAX_CONNECTIONS,
  MAX_USED_REFRESH_TOKENS,
  refreshTokens,
  revokeConnection,
  verifyBearer,
} from "./tokens";

const RESOURCE = "https://app.test/api/mcp";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const VERIFIER = "v".repeat(43);
const CHALLENGE = "7w_YNF9DSfIdPf_pRjSq646_kPr-2-o9NAl16JGghdM";

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
});
afterEach(() => temp.cleanup());

const count = (sql: string) => (openAppDb().prepare(sql).get() as { n: number }).n;
const newClient = (now?: number) => registerClient({ client_name: "App", redirect_uris: [REDIRECT] }, now).client_id;

const code = (userId: string, clientId: string, now?: number) =>
  createCode(
    {
      userId,
      clientId,
      scopes: ["read", "write"],
      lang: "en",
      codeChallenge: CHALLENGE,
      redirectUri: REDIRECT,
      resource: RESOURCE,
    },
    now
  );

const connect = (userId: string, clientId = newClient(), now?: number) =>
  exchangeCode({ code: code(userId, clientId, now), clientId, redirectUri: REDIRECT, codeVerifier: VERIFIER }, now);

describe("growth of app.db", () => {
  it("keeps a bounded number of rotated refresh tokens per connection", () => {
    const userId = createUser();
    const clientId = newClient();
    let tokens = connect(userId, clientId);
    const first = tokens.refresh_token;
    let recent = first;
    for (let turn = 0; turn < MAX_USED_REFRESH_TOKENS + 20; turn += 1) {
      recent = tokens.refresh_token;
      tokens = refreshTokens({ refreshToken: recent, clientId });
    }
    expect(count("SELECT COUNT(*) AS n FROM oauth_tokens")).toBeLessThanOrEqual(MAX_USED_REFRESH_TOKENS + 2);
    // Reuse of a recently rotated token still ends the connection.
    expect(() => refreshTokens({ refreshToken: recent, clientId })).toThrow();
    expect(verifyBearer(tokens.access_token, RESOURCE)).toBeNull();
  });

  it("keeps a bounded number of codes and app connections per user, dropping the oldest", () => {
    const userId = createUser();
    const clientId = newClient();
    for (let i = 0; i < MAX_CODES_PER_USER + 10; i += 1) code(userId, clientId);
    expect(count("SELECT COUNT(*) AS n FROM oauth_codes")).toBeLessThanOrEqual(MAX_CODES_PER_USER);

    const start = Date.now();
    const oldest = connect(userId, clientId, start);
    createPersonalToken({ userId, scopes: ["read"], lang: "en", label: "kept" }, start);
    let newest = oldest;
    for (let i = 1; i <= MAX_CONNECTIONS; i += 1) newest = connect(userId, clientId, start + i);
    expect(listConnections(userId).filter((item) => item.kind === "app")).toHaveLength(MAX_CONNECTIONS);
    expect(listConnections(userId).filter((item) => item.kind === "token")).toHaveLength(1);
    expect(verifyBearer(oldest.access_token, RESOURCE)).toBeNull();
    expect(verifyBearer(newest.access_token, RESOURCE)).not.toBeNull();
  });

  it("caps registrations nobody connected", () => {
    const userId = createUser();
    const connected = newClient(1);
    connect(userId, connected);
    const db = openAppDb();
    const insert = db.prepare("INSERT INTO oauth_clients (client_id, name, redirect_uris, created_at) VALUES (?, 'x', '[]', ?)");
    db.exec("BEGIN");
    for (let i = 0; i < MAX_UNUSED_CLIENTS + 5; i += 1) insert.run(`spam-${i}`, 10 + i);
    db.exec("COMMIT");
    cleanupOAuth(1000);
    expect(count("SELECT COUNT(*) AS n FROM oauth_clients WHERE connected_at IS NULL")).toBe(MAX_UNUSED_CLIENTS);
    expect(getClient("spam-0")).toBeNull();
    expect(getClient(connected)).not.toBeNull();
  });

  it("remembers an app the user once connected, so that it can reconnect after being revoked", () => {
    const userId = createUser();
    const clientId = newClient();
    connect(userId, clientId);
    revokeConnection(userId, listConnections(userId)[0].id);
    cleanupOAuth(Date.now() + UNUSED_CLIENT_TTL_MS * 2);
    expect(getClient(clientId)).not.toBeNull();
  });
});

describe("what the user is told about a connection", () => {
  const rotate = (scope?: string) => {
    const userId = createUser();
    const clientId = newClient();
    const start = Date.now() - 10 * 24 * 60 * 60 * 1000;
    const tokens = connect(userId, clientId, start);
    verifyBearer(tokens.access_token, RESOURCE, start + 1000);
    const next = refreshTokens({ refreshToken: tokens.refresh_token, clientId, scope }, start + 2000);
    return { userId, clientId, start, next };
  };

  it("shows write access as long as the app can still get it", () => {
    const { userId } = rotate("read");
    expect(listConnections(userId)).toMatchObject([{ access: "write" }]);
  });

  it("keeps the creation and last-use dates through token rotation", () => {
    const { userId, start } = rotate();
    expect(listConnections(userId)).toMatchObject([{ createdAt: start, lastUsedAt: start + 1000 }]);
  });
});

describe("account deletion", () => {
  it("ends every token and pending code at once", () => {
    const userId = createUser();
    const clientId = newClient();
    const tokens = connect(userId, clientId);
    const personal = createPersonalToken({ userId, scopes: ["read"], lang: "en", label: "a" });
    const pending = code(userId, clientId);
    deleteUser(userId);
    expect(verifyBearer(tokens.access_token, RESOURCE)).toBeNull();
    expect(verifyBearer(personal.token, RESOURCE)).toBeNull();
    expect(() => refreshTokens({ refreshToken: tokens.refresh_token, clientId })).toThrow();
    expect(() => exchangeCode({ code: pending, clientId, redirectUri: REDIRECT, codeVerifier: VERIFIER })).toThrow();
  });
});

describe("which redirect hosts are trusted on consent", () => {
  it("is exact", () => {
    for (const uri of [REDIRECT, "https://chatgpt.com/connector/oauth/abc"]) expect(isKnownAssistant(new URL(uri))).toBe(true);
    for (const uri of [
      "https://claude.ai.evil.test/cb",
      "https://evilclaude.ai/cb",
      "https://claude.ai:444/cb",
      "https://cl\u0430ude.ai/cb",
      "http://claude.ai/cb",
    ]) {
      expect(isKnownAssistant(new URL(uri)), uri).toBe(false);
    }
  });
});

describe("client names", () => {
  it("does not keep a name made of invisible characters", () => {
    expect(cleanName("ㅤᅟﾠ")).toBe("");
  });
});
