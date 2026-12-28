/** Accounts in app.db: a user with an email is an account, one without is a guest. No request context. */
import { openAppDb, transaction } from "@/lib/db";
import { startOnboarding } from "@/lib/onboarding/state";
import { createSecret, createUser, deleteOtherSessions, hashSecret } from "./session";

export const RESET_TTL_MS = 30 * 60 * 1000;

export interface User {
  id: string;
  email: string | null;
  passwordHash: string | null;
  googleSub: string | null;
  emailVerified: boolean;
}

export class EmailTakenError extends Error {
  constructor() {
    super("An account with this email exists");
    this.name = "EmailTakenError";
  }
}

export const normalizeEmail = (email: string): string => email.trim().toLowerCase();

const find = (where: "id" | "email" | "google_sub", value: string): User | null => {
  const row = openAppDb()
    .prepare(`SELECT id, email, password_hash, google_sub, email_verified FROM users WHERE ${where} = ?`)
    .get(value) as
    | { id: string; email: string | null; password_hash: string | null; google_sub: string | null; email_verified: number }
    | undefined;
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    googleSub: row.google_sub,
    emailVerified: row.email_verified === 1,
  };
};

export const findUser = (userId: string): User | null => find("id", userId);
export const findByEmail = (email: string): User | null => find("email", normalizeEmail(email));
export const findByGoogle = (sub: string): User | null => find("google_sub", sub);

export const isAccount = (userId: string): boolean => Boolean(findUser(userId)?.email);

export interface Credentials {
  email: string;
  passwordHash?: string;
  googleSub?: string;
  emailVerified?: boolean;
}

/**
 * Turns the guest `guestId` into an account, so that it keeps its data, or creates a new user when
 * there is no guest. The new account starts its first sign-in. Throws EmailTakenError.
 */
export const createAccountUser = (guestId: string | null, credentials: Credentials): string => {
  const db = openAppDb();
  const created = transaction(db, () => {
    const email = normalizeEmail(credentials.email);
    if (findByEmail(email)) throw new EmailTakenError();
    const guest = guestId ? findUser(guestId) : null;
    const userId = guest && !guest.email ? guest.id : createUser();
    db.prepare("UPDATE users SET email = ?, password_hash = ?, google_sub = ?, email_verified = ? WHERE id = ?").run(
      email,
      credentials.passwordHash ?? null,
      credentials.googleSub ?? null,
      credentials.emailVerified ? 1 : 0,
      userId
    );
    return userId;
  });
  startOnboarding(created);
  return created;
};

export const linkGoogle = (userId: string, sub: string, email: string): void => {
  openAppDb()
    .prepare("UPDATE users SET google_sub = ?, email_verified = MAX(email_verified, email = ?) WHERE id = ?")
    .run(sub, normalizeEmail(email), userId);
};

const disconnectAssistants = (userId: string): void => {
  const db = openAppDb();
  db.prepare("DELETE FROM oauth_tokens WHERE user_id = ?").run(userId);
  db.prepare("DELETE FROM oauth_codes WHERE user_id = ?").run(userId);
};

/**
 * A new password. Every other browser is signed out and reset links stop working; replacing a password
 * also disconnects assistants and Google, because whoever knew the old one may have connected
 * something. The owner's Google sign-in with a confirmed email joins again by itself.
 */
export const setPassword = (userId: string, passwordHash: string, currentToken = ""): void => {
  const db = openAppDb();
  transaction(db, () => {
    const replacing = Boolean(findUser(userId)?.passwordHash);
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(passwordHash, userId);
    db.prepare("DELETE FROM password_resets WHERE user_id = ?").run(userId);
    deleteOtherSessions(userId, currentToken);
    if (replacing) {
      disconnectAssistants(userId);
      db.prepare("UPDATE users SET google_sub = NULL WHERE id = ?").run(userId);
    }
  });
};

/** A single-use token for a reset link; only its hash is stored, and only the newest one works. */
export const createReset = (userId: string, now = Date.now()): string => {
  const token = createSecret();
  const db = openAppDb();
  transaction(db, () => {
    db.prepare("DELETE FROM password_resets WHERE user_id = ? OR expires_at <= ?").run(userId, now);
    db.prepare("INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(
      hashSecret(token),
      userId,
      now + RESET_TTL_MS
    );
  });
  return token;
};

export const resetIsValid = (token: string, now = Date.now()): boolean =>
  openAppDb()
    .prepare("SELECT 1 FROM password_resets WHERE token_hash = ? AND expires_at > ?")
    .get(hashSecret(token), now) !== undefined;

/**
 * Uses a reset token. The link proves ownership of the email, so whatever somebody else may have set
 * up in the account is cut off: sessions, assistants and the linked Google account (the owner's own
 * Google sign-in with this email joins again by itself).
 */
export const resetPassword = (token: string, passwordHash: string, now = Date.now()): boolean => {
  const db = openAppDb();
  return transaction(db, () => {
    const row = db
      .prepare("DELETE FROM password_resets WHERE token_hash = ? AND expires_at > ? RETURNING user_id")
      .get(hashSecret(token), now) as { user_id: string } | undefined;
    if (!row) return false;
    setPassword(row.user_id, passwordHash);
    // Also for an account that had no password, which setPassword leaves connected.
    disconnectAssistants(row.user_id);
    db.prepare("UPDATE users SET email_verified = 1, google_sub = NULL WHERE id = ?").run(row.user_id);
    return true;
  });
};
