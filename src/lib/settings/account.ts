/** Account-level operations behind /settings: what a user has, and erasing it all. */
import { deleteUser } from "@/lib/auth/session";
import { openAppDb, openUserDb, transaction } from "@/lib/db";
import { DISPLAY_CURRENCY_SETTING } from "@/lib/dataset";
import { setSetting } from "@/lib/dataset/store";
import { ONBOARDING_SETTING } from "@/lib/onboarding/state";
import { HAS_BUSINESS_SETTING, hasBusiness } from "./business";
import { CAPITAL_SETTING } from "./capital";

/** Accounts the user imported or typed in; demo data does not count. */
export const hasRealAccounts = (userId: string): boolean =>
  openUserDb(userId).prepare("SELECT 1 FROM accounts WHERE is_demo = 0 LIMIT 1").get() !== undefined;

/** Anything the user would miss: real accounts, chats, or rules and recipes they taught the app. */
export const hasContent = (userId: string): boolean =>
  openUserDb(userId)
    .prepare(
      `SELECT 1 FROM accounts WHERE is_demo = 0
       UNION ALL SELECT 1 FROM chats UNION ALL SELECT 1 FROM recipes
       UNION ALL SELECT 1 FROM dashboard_charts WHERE deleted_at IS NULL
       UNION ALL SELECT 1 FROM rules WHERE is_demo = 0 UNION ALL SELECT 1 FROM own_accounts WHERE is_demo = 0
       UNION ALL SELECT 1 FROM memory_notes WHERE is_demo = 0 UNION ALL SELECT 1 FROM categories WHERE is_demo = 0
       UNION ALL SELECT 1 FROM category_groups WHERE is_demo = 0 LIMIT 1`
    )
    .get() !== undefined;

/** Deletes the database file and every app.db row of the user. */
export const eraseAccount = (userId: string): void => {
  deleteUser(userId);
  // The write-ahead log still holds the old rows until it is folded back into the database.
  openAppDb().exec("PRAGMA wal_checkpoint(TRUNCATE)");
};

/** Preferences of the account itself, which outlive its data. */
const KEPT_SETTINGS = [DISPLAY_CURRENCY_SETTING, HAS_BUSINESS_SETTING, CAPITAL_SETTING, ONBOARDING_SETTING];

/**
 * Empties the user's database and keeps the account: sign-in, sessions, connected assistants and AI
 * usage counters stay in app.db. The tables are read from the database, so a new one is emptied too.
 */
export const eraseData = (userId: string): void => {
  const db = openUserDb(userId);
  transaction(db, () => {
    db.exec("PRAGMA defer_foreign_keys = ON");
    // Otherwise it would switch off with the last business account.
    if (hasBusiness(userId)) setSetting(userId, HAS_BUSINESS_SETTING, true);
    // So that a tab still showing a chat cannot bring it back.
    db.exec("INSERT OR IGNORE INTO deleted_chats (id) SELECT id FROM chats");
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT IN ('deleted_chats', 'settings') AND name NOT LIKE 'sqlite^_%' ESCAPE '^'")
      .all() as { name: string }[];
    for (const { name } of tables) db.exec(`DELETE FROM "${name}"`);
    db.prepare(`DELETE FROM settings WHERE key NOT IN (${KEPT_SETTINGS.map(() => "?").join(", ")})`).run(...KEPT_SETTINGS);
  });
  // Deleted rows must not stay readable in the file or its write-ahead log.
  db.exec("VACUUM");
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  // A link handed out earlier must not add files afterwards.
  openAppDb().prepare("DELETE FROM upload_links WHERE user_id = ?").run(userId);
};
