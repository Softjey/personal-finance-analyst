/**
 * Undo for the latest manual change: the rows as they were before it, kept in the user's own
 * database (one slot, short lived). Restoring needs no data from the client beyond the token.
 */
import { randomUUID } from "node:crypto";
import { openUserDb, transaction } from "@/lib/db";
import { getSetting, setSetting } from "./store";

const SETTING = "undo";
const TTL_MS = 10 * 60_000;

export type Row = Record<string, string | number | null>;

export interface Snapshot {
  accounts?: Row[];
  transactions?: Row[];
  planned?: Row[];
  rules?: Row[];
  /** Ids of rules the change created; undo removes them. */
  createdRules?: string[];
}

/** Replaces any earlier undo and returns the token that restores this one. */
export const rememberUndo = (userId: string, snapshot: Snapshot): string => {
  const token = randomUUID();
  setSetting(userId, SETTING, { token, at: Date.now(), snapshot });
  return token;
};

export const forgetUndo = (userId: string): void => {
  openUserDb(userId).prepare("DELETE FROM settings WHERE key = ?").run(SETTING);
};

/** False when the token is unknown, already used or too old. */
export const undo = (userId: string, token: string): boolean => {
  const saved = getSetting<{ token: string; at: number; snapshot: Snapshot }>(userId, SETTING);
  if (!saved || saved.token !== token || Date.now() - saved.at > TTL_MS) return false;
  const db = openUserDb(userId);
  const { snapshot } = saved;

  // Column names come from our own SELECT *, never from a request.
  const upsert = (table: string, rows: Row[] = []) => {
    for (const row of rows) {
      const columns = Object.keys(row);
      db.prepare(
        `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})
         ON CONFLICT(id) DO UPDATE SET ${columns.map((column) => `${column} = excluded.${column}`).join(", ")}`
      ).run(...columns.map((column) => row[column]));
    }
  };

  transaction(db, () => {
    upsert("accounts", snapshot.accounts);
    // A row whose account is gone by now (removed some other way) cannot come back.
    const hasAccount = db.prepare("SELECT 1 FROM accounts WHERE id = ?");
    const owned = (rows: Row[] = []) => rows.filter((row) => hasAccount.get(row.account_id) !== undefined);
    upsert("transactions", owned(snapshot.transactions));
    upsert("planned_transactions", owned(snapshot.planned));
    for (const ruleId of snapshot.createdRules ?? []) db.prepare("DELETE FROM category_rules WHERE id = ?").run(ruleId);
    for (const rule of snapshot.rules ?? []) db.prepare("DELETE FROM category_rules WHERE pattern = ?").run(rule.pattern);
    upsert("category_rules", snapshot.rules);
  });
  forgetUndo(userId);
  return true;
};
