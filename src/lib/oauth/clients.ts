/** Dynamic client registration (RFC 7591) for public clients, and redirect URI matching. */
import { z } from "zod";
import { openAppDb } from "@/lib/db";
import { createSecret } from "@/lib/auth/session";
import { OAuthError } from "./types";

/** A registered client that nobody connected is removed after this long. */
export const UNUSED_CLIENT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Anyone can register, so the oldest unconnected ones also go past this number (about 30 MB). */
export const MAX_UNUSED_CLIENTS = 10_000;

export interface OAuthClient {
  clientId: string;
  /** Chosen by whoever registered it: untrusted text. */
  name: string;
  redirectUris: string[];
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export const isLoopback = (uri: URL): boolean => uri.protocol === "http:" && LOOPBACK_HOSTS.has(uri.hostname);

/** Where the hosted assistants receive their codes. Anyone else's site gets a warning on consent. */
const ASSISTANT_HOSTS = new Set(["claude.ai", "claude.com", "chatgpt.com", "chat.openai.com"]);

export const isKnownAssistant = (uri: URL): boolean => uri.protocol === "https:" && ASSISTANT_HOSTS.has(uri.host);

const parseRedirect = (value: string): URL | null => {
  // Printable ASCII only: the value goes into a Location header exactly as registered.
  if (value.length > 2000 || !/^[!-~]+$/.test(value) || value.includes("#")) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password) return null;
    return url.protocol === "https:" || isLoopback(url) ? url : null;
  } catch {
    return null;
  }
};

/** Exact string match; only for loopback addresses may the port differ (RFC 8252 section 7.3). */
export const matchesRedirect = (registered: readonly string[], requested: string): boolean => {
  if (registered.includes(requested)) return true;
  const url = parseRedirect(requested);
  if (!url || !isLoopback(url)) return false;
  return registered.some((value) => {
    const other = parseRedirect(value);
    return (
      other !== null &&
      isLoopback(other) &&
      other.hostname === url.hostname &&
      other.pathname === url.pathname &&
      other.search === url.search
    );
  });
};

/** Control, formatting and direction-override characters could disguise the name on screen. */
export const cleanName = (value: string): string =>
  value.replace(/[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80);

const Registration = z.object({
  client_name: z.string().max(1000).optional(),
  redirect_uris: z.array(z.string()).min(1).max(10),
});

/**
 * Removes expired codes and tokens, and clients nobody ever connected. A client that was connected
 * stays: apps keep their id and could not come back after a revocation without it.
 */
export const cleanupOAuth = (now = Date.now()): void => {
  const db = openAppDb();
  // Used codes are kept for a day, so that a late replay still revokes what they issued.
  db.prepare("DELETE FROM oauth_codes WHERE expires_at <= ?").run(now - 24 * 60 * 60 * 1000);
  db.prepare("DELETE FROM oauth_tokens WHERE expires_at IS NOT NULL AND expires_at <= ?").run(now);
  const unused =
    "connected_at IS NULL AND NOT EXISTS (SELECT 1 FROM oauth_codes c WHERE c.client_id = oauth_clients.client_id)";
  db.prepare(`DELETE FROM oauth_clients WHERE created_at <= ? AND ${unused}`).run(now - UNUSED_CLIENT_TTL_MS);
  db.prepare(
    `DELETE FROM oauth_clients WHERE client_id IN ` +
      `(SELECT client_id FROM oauth_clients WHERE ${unused} ORDER BY created_at DESC LIMIT -1 OFFSET ?)`
  ).run(MAX_UNUSED_CLIENTS);
};

export const registerClient = (body: unknown, now = Date.now()) => {
  const parsed = Registration.safeParse(body);
  if (!parsed.success) throw new OAuthError("invalid_client_metadata", "redirect_uris is required (1 to 10 addresses).");
  const { redirect_uris: redirectUris } = parsed.data;
  if (!redirectUris.every(parseRedirect)) {
    throw new OAuthError("invalid_redirect_uri", "Redirect addresses must use https, or http on localhost.");
  }
  cleanupOAuth(now);
  const clientId = createSecret(24);
  const name = cleanName(parsed.data.client_name ?? "") || "MCP client";
  openAppDb()
    .prepare("INSERT INTO oauth_clients (client_id, name, redirect_uris, created_at) VALUES (?, ?, ?, ?)")
    .run(clientId, name, JSON.stringify(redirectUris), now);
  return {
    client_id: clientId,
    client_id_issued_at: Math.floor(now / 1000),
    client_name: name,
    redirect_uris: redirectUris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
};

export const getClient = (clientId: string): OAuthClient | null => {
  const row = openAppDb()
    .prepare("SELECT client_id, name, redirect_uris FROM oauth_clients WHERE client_id = ?")
    .get(clientId) as { client_id: string; name: string; redirect_uris: string } | undefined;
  return row ? { clientId: row.client_id, name: row.name, redirectUris: JSON.parse(row.redirect_uris) as string[] } : null;
};
