/**
 * Single-use upload links: how an assistant gets a file that does not fit in a tool call, either with
 * `curl` from its terminal or by giving the person a page to drop files on. A link lets its holder add
 * files to one user's waiting uploads, once, and nothing else.
 */
import { createHash, randomBytes } from "node:crypto";
import { openAppDb } from "@/lib/db";

export const UPLOAD_LINK_MINUTES = 15;
const TTL_MS = UPLOAD_LINK_MINUTES * 60 * 1000;
const PER_USER = 5;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

const hash = (token: string): string => createHash("sha256").update(token).digest("hex");

export const createUploadLink = (userId: string, now = Date.now()): string => {
  const db = openAppDb();
  const token = randomBytes(32).toString("base64url");
  db.prepare("DELETE FROM upload_links WHERE expires_at <= ?").run(now);
  db.prepare("INSERT INTO upload_links (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(hash(token), userId, now + TTL_MS);
  db.prepare(
    "DELETE FROM upload_links WHERE user_id = ?1 AND token_hash NOT IN (SELECT token_hash FROM upload_links WHERE user_id = ?1 ORDER BY expires_at DESC, rowid DESC LIMIT ?2)"
  ).run(userId, PER_USER);
  return token;
};

/** Whose link it is, without using it. */
export const findUploadLink = (token: string, now = Date.now()): string | null => {
  if (!TOKEN.test(token)) return null;
  const row = openAppDb().prepare("SELECT user_id FROM upload_links WHERE token_hash = ? AND expires_at > ?").get(hash(token), now) as
    | { user_id: string }
    | undefined;
  return row?.user_id ?? null;
};

/** True for the one caller that used the link up. */
export const takeUploadLink = (token: string): boolean =>
  openAppDb().prepare("DELETE FROM upload_links WHERE token_hash = ?").run(hash(token)).changes > 0;
