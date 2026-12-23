/** Identity without request context: users, sessions and access keys in app.db. */
import { createHash, randomBytes } from "node:crypto";
import { deleteUserData, openAppDb } from "@/lib/db";

export const SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000;

/** Visits are recorded at most this often, so reads rarely write. */
const SEEN_PRECISION_MS = 60 * 60 * 1000;

/** Secrets are random (>=128 bits), so a fast hash is enough to store them. */
export const hashSecret = (secret: string): string => createHash("sha256").update(secret).digest("hex");

export const createSecret = (bytes = 32): string => randomBytes(bytes).toString("base64url");

export const createUser = (now = Date.now()): string => {
  const userId = randomBytes(16).toString("hex");
  openAppDb().prepare("INSERT INTO users (id, created_at) VALUES (?, ?)").run(userId, now);
  return userId;
};

export const createSession = (userId: string, now = Date.now()): string => {
  const token = createSecret();
  const db = openAppDb();
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);
  db.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").run(
    hashSecret(token),
    userId,
    now,
    now + SESSION_TTL_MS
  );
  db.prepare("UPDATE users SET last_seen_at = ? WHERE id = ?").run(now, userId);
  return token;
};

export const resolveSession = (token: string | undefined, now = Date.now()): string | null => {
  if (!token) return null;
  const db = openAppDb();
  const row = db
    .prepare("SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?")
    .get(hashSecret(token), now) as { user_id: string } | undefined;
  if (row) {
    db.prepare("UPDATE users SET last_seen_at = ? WHERE id = ? AND COALESCE(last_seen_at, 0) <= ?").run(
      now,
      row.user_id,
      now - SEEN_PRECISION_MS
    );
  }
  return row?.user_id ?? null;
};

export const deleteSession = (token: string): void => {
  openAppDb().prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashSecret(token));
};

/** A new access key (shown once; only its hash is stored). The previous one stops working. */
export const regenerateAccessKey = (userId: string): string => {
  const key = createSecret(24);
  openAppDb().prepare("UPDATE users SET access_key_hash = ? WHERE id = ?").run(hashSecret(key), userId);
  return key;
};

export const findUserByAccessKey = (key: string): string | null => {
  const trimmed = key.trim();
  if (!trimmed) return null;
  const row = openAppDb().prepare("SELECT id FROM users WHERE access_key_hash = ?").get(hashSecret(trimmed)) as
    | { id: string }
    | undefined;
  return row?.id ?? null;
};

/** Deletes the account: the database file and every app.db row of the user. */
export const deleteUser = (userId: string): void => deleteUserData(userId);
