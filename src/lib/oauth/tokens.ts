/** Authorization codes, access, refresh and personal tokens. Only hashes are stored. */
import { createHash } from "node:crypto";
import { createSecret, hashSecret } from "@/lib/auth/session";
import { openAppDb, transaction, type Database } from "@/lib/db";
import { assistantOf, type AssistantId } from "./assistants";
import { levelOf, OAuthError, parseScopes, toLang, type Scope, type TokenLang } from "./types";

export const CODE_TTL_MS = 60 * 1000;
export const ACCESS_TTL_MS = 60 * 60 * 1000;
export const REFRESH_TTL_MS = 90 * 24 * 60 * 60 * 1000;
export const MAX_PERSONAL_TOKENS = 20;
/** Per user; past these the oldest go, so that no one visitor can fill the disk. */
export const MAX_CONNECTIONS = 20;
export const MAX_CODES_PER_USER = 20;
/** Rotated refresh tokens kept per connection, to notice one being replayed. */
export const MAX_USED_REFRESH_TOKENS = 50;

const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
export const CODE_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

const challengeOf = (verifier: string): string => createHash("sha256").update(verifier).digest("base64url");

export interface Grant {
  userId: string;
  scopes: Scope[];
  lang: TokenLang;
}

export const createCode = (
  grant: Grant & { clientId: string; codeChallenge: string; redirectUri: string; resource: string },
  now = Date.now()
): string => {
  const code = createSecret();
  openAppDb()
    .prepare(
      "INSERT INTO oauth_codes (code_hash, grant_id, client_id, user_id, scopes, lang, code_challenge, redirect_uri, resource, expires_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )
    .run(
      hashSecret(code),
      createSecret(16),
      grant.clientId,
      grant.userId,
      grant.scopes.join(" "),
      grant.lang,
      grant.codeChallenge,
      grant.redirectUri,
      grant.resource,
      now + CODE_TTL_MS
    );
  openAppDb()
    .prepare(
      "DELETE FROM oauth_codes WHERE code_hash IN " +
        "(SELECT code_hash FROM oauth_codes WHERE user_id = ? ORDER BY expires_at DESC, rowid DESC LIMIT -1 OFFSET ?)"
    )
    .run(grant.userId, MAX_CODES_PER_USER);
  return code;
};

interface TokenRow {
  token_hash: string;
  grant_id: string;
  kind: "access" | "refresh" | "personal";
  client_id: string | null;
  user_id: string;
  scopes: string;
  lang: string;
  label: string | null;
  resource: string | null;
  created_at: number;
  expires_at: number | null;
  last_used_at: number | null;
  used_at: number | null;
}

const insertToken = (db: Database, row: Omit<TokenRow, "last_used_at" | "used_at">): void => {
  db.prepare(
    "INSERT INTO oauth_tokens (token_hash, grant_id, kind, client_id, user_id, scopes, lang, label, resource, created_at, expires_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).run(
    row.token_hash,
    row.grant_id,
    row.kind,
    row.client_id,
    row.user_id,
    row.scopes,
    row.lang,
    row.label,
    row.resource,
    row.created_at,
    row.expires_at
  );
};

/** An assistant using the account counts as activity, so the inactive-account cleanup keeps it. It is
 * kept on the user, because token rows are purged when they expire. */
const recordUse = (db: Database, userId: string, now: number): void => {
  db.prepare("UPDATE users SET last_seen_at = ? WHERE id = ? AND COALESCE(last_seen_at, 0) < ?").run(now, userId, now - 60_000);
};

const revokeGrant = (db: Database, grantId: string): void => {
  db.prepare("DELETE FROM oauth_tokens WHERE grant_id = ?").run(grantId);
};

export interface TokenResponse {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
}

const issue = (
  db: Database,
  grant: { grant_id: string; client_id: string; user_id: string; lang: string; resource: string },
  scopes: { access: string; refresh: string },
  now: number,
  /** When the user approved the connection; rotation keeps it. */
  createdAt = now
): TokenResponse => {
  const access = `pfa_at_${createSecret()}`;
  const refresh = `pfa_rt_${createSecret()}`;
  const common = { ...grant, label: null, created_at: createdAt };
  insertToken(db, { ...common, token_hash: hashSecret(access), kind: "access", scopes: scopes.access, expires_at: now + ACCESS_TTL_MS });
  insertToken(db, { ...common, token_hash: hashSecret(refresh), kind: "refresh", scopes: scopes.refresh, expires_at: now + REFRESH_TTL_MS });
  return {
    access_token: access,
    token_type: "Bearer",
    expires_in: ACCESS_TTL_MS / 1000,
    refresh_token: refresh,
    scope: scopes.access,
  };
};

const invalidGrant = () => new OAuthError("invalid_grant", "The code or token is invalid, expired or already used.");

/**
 * Trades a code for tokens. A code works once: a second use revokes what the first one issued, and a
 * wrong verifier or redirect address burns it.
 */
export const exchangeCode = (
  input: { code: string; clientId: string; redirectUri: string; codeVerifier: string },
  now = Date.now()
): TokenResponse => {
  const db = openAppDb();
  // Errors are returned out of the transaction, not thrown inside it, so revocations are kept.
  const result = transaction(db, () => {
    const row = db.prepare("SELECT * FROM oauth_codes WHERE code_hash = ?").get(hashSecret(input.code)) as
      | {
          grant_id: string;
          client_id: string;
          user_id: string;
          scopes: string;
          lang: string;
          code_challenge: string;
          redirect_uri: string;
          resource: string;
          expires_at: number;
          used_at: number | null;
        }
      | undefined;
    if (!row || row.client_id !== input.clientId) return null;
    if (row.used_at !== null) {
      revokeGrant(db, row.grant_id);
      return null;
    }
    db.prepare("UPDATE oauth_codes SET used_at = ? WHERE code_hash = ?").run(now, hashSecret(input.code));
    if (
      row.expires_at <= now ||
      row.redirect_uri !== input.redirectUri ||
      !VERIFIER.test(input.codeVerifier) ||
      challengeOf(input.codeVerifier) !== row.code_challenge
    ) {
      return null;
    }
    const { grant_id, client_id, user_id, lang, resource, scopes } = row;
    const tokens = issue(db, { grant_id, client_id, user_id, lang, resource }, { access: scopes, refresh: scopes }, now);
    db.prepare("UPDATE oauth_clients SET connected_at = COALESCE(connected_at, ?) WHERE client_id = ?").run(now, client_id);
    // The connections refreshed longest ago make room.
    db.prepare(
      "DELETE FROM oauth_tokens WHERE grant_id IN (SELECT grant_id FROM oauth_tokens " +
        "WHERE user_id = ? AND kind = 'refresh' GROUP BY grant_id ORDER BY MAX(expires_at) DESC LIMIT -1 OFFSET ?)"
    ).run(user_id, MAX_CONNECTIONS);
    return tokens;
  });
  if (!result) throw invalidGrant();
  return result;
};

/** Rotates a refresh token. Presenting an already rotated one revokes the whole connection. */
export const refreshTokens = (
  input: { refreshToken: string; clientId: string; scope?: string | null },
  now = Date.now()
): TokenResponse => {
  const db = openAppDb();
  const result = transaction(db, () => {
    const row = db.prepare("SELECT * FROM oauth_tokens WHERE token_hash = ? AND kind = 'refresh'").get(
      hashSecret(input.refreshToken)
    ) as TokenRow | undefined;
    if (!row || row.client_id !== input.clientId) return invalidGrant();
    if (row.used_at !== null) {
      revokeGrant(db, row.grant_id);
      return invalidGrant();
    }
    if ((row.expires_at ?? 0) <= now) return invalidGrant();
    const granted = parseScopes(row.scopes);
    const asked = input.scope ? parseScopes(input.scope) : granted;
    if (!asked.length || asked.some((scope) => !granted.includes(scope))) {
      return new OAuthError("invalid_scope", "More access than the user approved.");
    }
    const { used } = db.prepare("SELECT MAX(last_used_at) AS used FROM oauth_tokens WHERE grant_id = ?").get(row.grant_id) as {
      used: number | null;
    };
    db.prepare("UPDATE oauth_tokens SET used_at = ? WHERE token_hash = ?").run(now, row.token_hash);
    recordUse(db, row.user_id, now);
    db.prepare("DELETE FROM oauth_tokens WHERE grant_id = ? AND kind = 'access'").run(row.grant_id);
    const grant = {
      grant_id: row.grant_id,
      client_id: input.clientId,
      user_id: row.user_id,
      lang: row.lang,
      resource: row.resource ?? "",
    };
    const tokens = issue(db, grant, { access: asked.join(" "), refresh: row.scopes }, now, row.created_at);
    // The access token that was used is gone, so its date moves to the new refresh token.
    db.prepare("UPDATE oauth_tokens SET last_used_at = ? WHERE token_hash = ?").run(used, hashSecret(tokens.refresh_token));
    db.prepare(
      "DELETE FROM oauth_tokens WHERE token_hash IN (SELECT token_hash FROM oauth_tokens " +
        "WHERE grant_id = ? AND used_at IS NOT NULL ORDER BY used_at DESC, rowid DESC LIMIT -1 OFFSET ?)"
    ).run(row.grant_id, MAX_USED_REFRESH_TOKENS);
    return tokens;
  });
  if (result instanceof OAuthError) throw result;
  return result;
};

/** RFC 7009: revoking either token ends the connection. Unknown tokens are silently accepted. */
export const revokeToken = (token: string, clientId: string): void => {
  const db = openAppDb();
  const row = db.prepare("SELECT grant_id, client_id FROM oauth_tokens WHERE token_hash = ?").get(hashSecret(token)) as
    | { grant_id: string; client_id: string | null }
    | undefined;
  if (row && row.client_id === clientId) revokeGrant(db, row.grant_id);
};

/** Who a bearer token stands for on the MCP server at `resource`, or null. */
export const verifyBearer = (
  token: string,
  resource: string,
  now = Date.now()
): Grant | null => {
  const db = openAppDb();
  const row = db.prepare("SELECT * FROM oauth_tokens WHERE token_hash = ? AND kind IN ('access', 'personal')").get(
    hashSecret(token)
  ) as TokenRow | undefined;
  if (!row) return null;
  if (row.expires_at !== null && row.expires_at <= now) return null;
  if (row.kind === "access" && row.resource !== resource) return null;
  recordUse(db, row.user_id, now);
  if ((row.last_used_at ?? 0) < now - 60_000) {
    db.prepare("UPDATE oauth_tokens SET last_used_at = ? WHERE token_hash = ?").run(now, row.token_hash);
  }
  return { userId: row.user_id, scopes: parseScopes(row.scopes), lang: toLang(row.lang) };
};

/** A token for tools without OAuth sign-in. Returned once. */
export const createPersonalToken = (
  input: Grant & { label: string },
  now = Date.now()
): { id: string; token: string } => {
  const db = openAppDb();
  const count = db
    .prepare("SELECT COUNT(*) AS n FROM oauth_tokens WHERE user_id = ? AND kind = 'personal'")
    .get(input.userId) as { n: number };
  if (count.n >= MAX_PERSONAL_TOKENS) throw new OAuthError("too_many_tokens", "Delete an old token first.", 409);
  const token = `pfa_pt_${createSecret()}`;
  const id = createSecret(16);
  insertToken(db, {
    token_hash: hashSecret(token),
    grant_id: id,
    kind: "personal",
    client_id: null,
    user_id: input.userId,
    scopes: input.scopes.join(" "),
    lang: input.lang,
    label: input.label,
    resource: null,
    created_at: now,
    expires_at: null,
  });
  return { id, token };
};

export interface Connection {
  id: string;
  kind: "app" | "token";
  /** The app's self-chosen name, or the label the user gave the token. */
  name: string;
  /** The assistant it came from, when we can tell. Personal tokens have none. */
  assistant: AssistantId | null;
  access: Scope;
  createdAt: number;
  lastUsedAt: number | null;
}

export const listConnections = (userId: string, now = Date.now()): Connection[] => {
  const rows = openAppDb()
    .prepare(
      "SELECT t.grant_id, t.kind, t.scopes, t.label, t.created_at, t.last_used_at, t.used_at, c.name, c.redirect_uris " +
        "FROM oauth_tokens t LEFT JOIN oauth_clients c ON c.client_id = t.client_id " +
        "WHERE t.user_id = ? AND (t.expires_at IS NULL OR t.expires_at > ?) ORDER BY t.created_at"
    )
    .all(userId, now) as unknown as (TokenRow & { name: string | null; redirect_uris: string | null })[];
  const byGrant = new Map<string, Connection>();
  for (const row of rows) {
    const found = byGrant.get(row.grant_id) ?? {
      id: row.grant_id,
      kind: row.kind === "personal" ? ("token" as const) : ("app" as const),
      name: (row.kind === "personal" ? row.label : row.name) ?? "",
      assistant: row.kind === "personal" ? null : assistantOf(row.name ?? "", JSON.parse(row.redirect_uris ?? "[]") as string[]),
      access: "read" as Scope,
      createdAt: row.created_at,
      lastUsedAt: null,
    };
    // Rows are oldest first, so the newest live refresh token decides what the connection may do.
    if (row.used_at === null) found.access = levelOf(parseScopes(row.scopes));
    if (row.last_used_at !== null) found.lastUsedAt = Math.max(found.lastUsedAt ?? 0, row.last_used_at);
    byGrant.set(row.grant_id, found);
  }
  return [...byGrant.values()].reverse();
};

/** Ends one of the user's connections; another user's id does nothing. */
export const revokeConnection = (userId: string, id: string): void => {
  const db = openAppDb();
  db.prepare("DELETE FROM oauth_tokens WHERE user_id = ? AND grant_id = ?").run(userId, id);
  db.prepare("DELETE FROM oauth_codes WHERE user_id = ? AND grant_id = ?").run(userId, id);
};
