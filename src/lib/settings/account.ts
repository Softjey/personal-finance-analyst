/** Account-level operations behind /settings: what a user has, their access key, and erasing it all. */
import { deleteUser, hashSecret, regenerateAccessKey } from "@/lib/auth/session";
import { openAppDb, openUserDb } from "@/lib/db";

export const hasAccessKey = (userId: string): boolean =>
  openAppDb().prepare("SELECT 1 FROM users WHERE id = ? AND access_key_hash IS NOT NULL").get(userId) !== undefined;

/** Accounts the user imported or typed in; demo data does not count. */
export const hasRealAccounts = (userId: string): boolean =>
  openUserDb(userId).prepare("SELECT 1 FROM accounts WHERE is_demo = 0 LIMIT 1").get() !== undefined;

/** Anything the user would miss: real accounts, chats, or rules and recipes they taught the app. */
export const hasContent = (userId: string): boolean =>
  openUserDb(userId)
    .prepare(
      `SELECT 1 FROM accounts WHERE is_demo = 0
       UNION ALL SELECT 1 FROM chats UNION ALL SELECT 1 FROM category_rules UNION ALL SELECT 1 FROM recipes LIMIT 1`
    )
    .get() !== undefined;

/**
 * A new access key. Replacing an old one also signs out every other device and disconnects every
 * assistant: whoever had the old key may still be signed in with it, or may have connected something
 * with it, and replacing a leaked key has to lock them out.
 */
export const replaceAccessKey = (userId: string, currentToken: string): string => {
  const replacing = hasAccessKey(userId);
  const key = regenerateAccessKey(userId);
  if (replacing) {
    const db = openAppDb();
    db.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?").run(userId, hashSecret(currentToken));
    db.prepare("DELETE FROM oauth_tokens WHERE user_id = ?").run(userId);
    db.prepare("DELETE FROM oauth_codes WHERE user_id = ?").run(userId);
  }
  return key;
};

/** Deletes the database file and every app.db row of the user. */
export const eraseAccount = (userId: string): void => {
  deleteUser(userId);
  // The write-ahead log still holds the old rows until it is folded back into the database.
  openAppDb().exec("PRAGMA wal_checkpoint(TRUNCATE)");
};
