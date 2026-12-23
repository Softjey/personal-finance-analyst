import { existsSync, rmSync } from "node:fs";
import path from "node:path";
import { APP_MIGRATIONS, USER_MIGRATIONS } from "./migrations";
import { assertUserId, dataDir, userDbPath } from "./paths";
import { openDatabase, type Database } from "./sqlite";

export { assertUserId, dataDir, USER_ID_PATTERN } from "./paths";
export { transaction, type Database } from "./sqlite";

const MAX_OPEN_USER_DBS = 100;

// Keyed by file path, so a changed DATA_DIR (tests) never reuses a handle. Survives dev-mode reloads.
const cache = ((globalThis as { __dbCache?: Map<string, Database> }).__dbCache ??= new Map<string, Database>());

const close = (file: string): void => {
  cache.get(file)?.close();
  cache.delete(file);
};

export const openAppDb = (): Database => {
  const file = path.join(dataDir(), "app.db");
  const cached = cache.get(file);
  if (cached && existsSync(file)) return cached;
  close(file);
  const db = openDatabase(file, APP_MIGRATIONS);
  cache.set(file, db);
  return db;
};

const userExists = (userId: string): boolean =>
  openAppDb().prepare("SELECT 1 FROM users WHERE id = ?").get(userId) !== undefined;

/**
 * The only way into a user's data. Throws for a malformed id or a user that does not exist, so a
 * deleted account is never recreated. Handles are cached: do not close them, and call again after
 * an `await` instead of holding on to one.
 */
export const openUserDb = (userId: string): Database => {
  const file = userDbPath(assertUserId(userId));
  const cached = cache.get(file);
  if (cached && existsSync(file)) {
    cache.delete(file);
    cache.set(file, cached);
    return cached;
  }
  close(file);
  if (!userExists(userId)) throw new Error("Unknown user");

  const userFiles = [...cache.keys()].filter((key) => !key.endsWith(`${path.sep}app.db`));
  userFiles.slice(0, Math.max(userFiles.length - MAX_OPEN_USER_DBS + 1, 0)).forEach(close);

  const db = openDatabase(file, USER_MIGRATIONS);
  cache.set(file, db);
  return db;
};

/** Removes the user's database files and every app.db row that refers to them. */
export const deleteUserData = (userId: string): void => {
  const file = userDbPath(userId);
  close(file);
  for (const suffix of ["", "-wal", "-shm", "-journal"]) rmSync(`${file}${suffix}`, { force: true });
  openAppDb().prepare("DELETE FROM users WHERE id = ?").run(userId);
};

export const closeAll = (): void => [...cache.keys()].forEach(close);
