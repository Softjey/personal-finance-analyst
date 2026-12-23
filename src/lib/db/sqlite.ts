import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export type Database = DatabaseSync;

/** Run `work` in one write transaction; rolls back if it throws. `work` must be synchronous. */
export const transaction = <T>(db: Database, work: () => T): T => {
  // Nested calls join the outer transaction, which rolls everything back on a throw.
  if (db.isTransaction) return work();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
};

/** Opens (creating if needed) a database and applies the migrations it has not seen (`PRAGMA user_version`). */
export const openDatabase = (file: string, migrations: readonly string[]): Database => {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;");
  const version = () => Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
  if (version() < migrations.length) {
    transaction(db, () => {
      for (let index = version(); index < migrations.length; index += 1) db.exec(migrations[index]);
      db.exec(`PRAGMA user_version = ${migrations.length}`);
    });
  }
  return db;
};
