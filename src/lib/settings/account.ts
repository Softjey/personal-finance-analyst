/** Account-level operations behind /settings: what a user has, and erasing it all. */
import { deleteUser } from "@/lib/auth/session";
import { openAppDb, openUserDb } from "@/lib/db";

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
