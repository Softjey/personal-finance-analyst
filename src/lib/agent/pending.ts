/**
 * Destructive steps the built-in chat proposed. The model cannot run them: the person presses
 * "confirm" in the app, and the server then runs the stored call.
 */
import { randomUUID } from "node:crypto";
import { openUserDb } from "@/lib/db";

const TTL_MS = 60 * 60 * 1000;
const MAX = 20;

export const savePending = (userId: string, tool: string, input: unknown): string => {
  const db = openUserDb(userId);
  const id = randomUUID();
  db.prepare("DELETE FROM pending_actions WHERE expires_at <= ?").run(Date.now());
  db.prepare("INSERT INTO pending_actions (id, tool, input, expires_at) VALUES (?, ?, ?, ?)").run(
    id,
    tool,
    JSON.stringify(input),
    Date.now() + TTL_MS
  );
  db.prepare("DELETE FROM pending_actions WHERE id NOT IN (SELECT id FROM pending_actions ORDER BY expires_at DESC, rowid DESC LIMIT ?)").run(MAX);
  return id;
};

/** Single use: the row is removed as it is read. Null when unknown, used or expired. */
export const takePending = (userId: string, id: string): { tool: string; input: unknown } | null => {
  const row = openUserDb(userId)
    .prepare("DELETE FROM pending_actions WHERE id = ? AND expires_at > ? RETURNING tool, input")
    .get(id, Date.now()) as { tool: string; input: string } | undefined;
  return row ? { tool: row.tool, input: JSON.parse(row.input) as unknown } : null;
};
