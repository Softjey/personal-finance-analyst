/**
 * Change history: every change made through `recordChange` can be taken back for 30 days.
 *
 * Temporary triggers log each row a change writes, whatever code writes it (cascades included), so no
 * writer has to describe its own undo. Stored: for added and deleted rows the whole row, for updated
 * rows the changed columns only, gzipped. An undo checks that the rows are still as the change left
 * them; rows changed later are reported as conflicts, and nothing is done unless the caller says to
 * skip them. Nothing younger than 30 days is ever dropped to make room, so that no later step (say,
 * one an instruction hidden in a statement asked for) can push a deletion out of the history.
 */
import { randomUUID } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { openUserDb, transaction, type Database } from "@/lib/db";
import { forgetUndo } from "@/lib/dataset/undo";
import { undoImport } from "@/lib/import/service/commit";

export const HISTORY_DAYS = 30;
export const HISTORY_LIMITS = { changes: 1000, bytes: 100 * 1024 * 1024 };
const TTL_MS = HISTORY_DAYS * 24 * 60 * 60 * 1000;

/** Tracked tables, parents before children (the order in which deleted rows come back). */
const TRACKED = [
  "accounts",
  "category_groups",
  "categories",
  "own_accounts",
  "rules",
  "memory_notes",
  "dashboard_charts",
  "settings",
  "deleted_chats",
  "chats",
  "import_drafts",
  "transactions",
  "planned_transactions",
  "messages",
] as const;

/** What an undo never touches: temporary or internal values. */
const IGNORED_SETTINGS = ["undo"];

export type Source = "ui" | "chat" | "mcp";
type Value = string | number | null;
type Row = Record<string, Value>;
/** [table, key, before (null: added), after (null: deleted)] */
type Entry = [string, Value, Row | null, Row | null];
export type Counts = Record<string, { added?: number; changed?: number; deleted?: number }>;

export interface Change {
  id: string;
  createdAt: number;
  source: Source;
  action: string;
  counts: Counts;
  undoneAt: number | null;
}

export class HistoryFullError extends Error {
  constructor() {
    super("The change history is full, so nothing was changed. Room appears as changes get older than 30 days.");
  }
}

interface Columns {
  key: string;
  names: string[];
}

const columnsOf = (db: Database, table: string): Columns => {
  const info = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string; pk: number }[];
  return { key: info.find((column) => column.pk === 1)?.name ?? "", names: info.map((column) => column.name) };
};

// Those the schema has.
const trackedTables = (db: Database): [string, Columns][] =>
  TRACKED.map((table): [string, Columns] => [table, columnsOf(db, table)]).filter(([, columns]) => columns.names.length > 0);

const startLog = (db: Database, tables: [string, Columns][]): void => {
  // So that rows dropped by INSERT OR REPLACE are logged too.
  db.exec("PRAGMA recursive_triggers = ON");
  db.exec("CREATE TEMP TABLE _log (tbl TEXT, key, old TEXT, new TEXT)");
  for (const [table, { key, names }] of tables) {
    const json = (alias: string) => `json_object(${names.map((name) => `'${name}', ${alias}."${name}"`).join(", ")})`;
    const log = (row: string, before: string, after: string) =>
      `INSERT INTO _log VALUES ('${table}', ${row}."${key}", ${before}, ${after});`;
    db.exec(`
      CREATE TEMP TRIGGER _log_${table}_insert AFTER INSERT ON main.${table} BEGIN ${log("NEW", "NULL", json("NEW"))} END;
      CREATE TEMP TRIGGER _log_${table}_update AFTER UPDATE ON main.${table} BEGIN ${log("NEW", json("OLD"), json("NEW"))} END;
      CREATE TEMP TRIGGER _log_${table}_delete AFTER DELETE ON main.${table} BEGIN ${log("OLD", json("OLD"), "NULL")} END;
    `);
  }
};

/** The net effect per row, however often it was written. */
const readLog = (db: Database): Entry[] => {
  const rows = db.prepare("SELECT tbl, key, old, new FROM _log ORDER BY rowid").all() as {
    tbl: string;
    key: Value;
    old: string | null;
    new: string | null;
  }[];
  const net = new Map<string, Entry>();
  for (const row of rows) {
    if (row.tbl === "settings" && IGNORED_SETTINGS.includes(String(row.key))) continue;
    const id = `${row.tbl}\n${row.key}`;
    const after = row.new === null ? null : (JSON.parse(row.new) as Row);
    const seen = net.get(id);
    if (seen) seen[3] = after;
    else net.set(id, [row.tbl, row.key, row.old === null ? null : (JSON.parse(row.old) as Row), after]);
  }
  return [...net.values()].flatMap<Entry>(([table, key, before, after]) => {
    if (!before && !after) return [];
    if (!before || !after) return [[table, key, before, after]];
    const changed = Object.keys(after).filter((name) => before[name] !== after[name]);
    if (!changed.length) return [];
    const pick = (row: Row) => Object.fromEntries(changed.map((name) => [name, row[name]]));
    return [[table, key, pick(before), pick(after)]];
  });
};

const NAMES: Record<string, string> = {
  memory_notes: "memory",
  planned_transactions: "planned",
  import_drafts: "imports",
  dashboard_charts: "charts",
};

const countsOf = (entries: Entry[]): Counts => {
  const counts: Counts = {};
  for (const [table, , before, after] of entries) {
    if (table === "deleted_chats") continue;
    const kind = !before ? "added" : !after ? "deleted" : "changed";
    const item = (counts[NAMES[table] ?? table] ??= {});
    item[kind] = (item[kind] ?? 0) + 1;
  }
  return counts;
};

const SAMPLE = 5;
const SAMPLE_FIELDS = ["date", "merchant", "description", "amount", "money_back", "money_back_category", "refund_of", "name", "title", "pattern", "category", "manual_category", "key", "conditions", "actions", "text", "digits"];

const brief = (row: Row | null, extra: readonly string[]): Record<string, Value> | null =>
  row && Object.fromEntries(Object.entries(row).filter(([name]) => SAMPLE_FIELDS.includes(name) || extra.includes(name)));

/** A few affected rows, for the person to check. */
const sampleOf = (entries: Entry[]) =>
  entries
    .filter(([table]) => table !== "deleted_chats")
    .slice(0, SAMPLE)
    .map(([table, id, before, after]) => ({
      table: NAMES[table] ?? table,
      id,
      before: brief(before, before && after ? Object.keys(before) : []),
      after: brief(after, before && after ? Object.keys(after) : []),
    }));

export const pruneHistory = (userId: string, now = Date.now()): void => {
  openUserDb(userId).prepare("DELETE FROM changes WHERE created_at <= ?").run(now - TTL_MS);
};

const room = (db: Database, size: number): void => {
  const used = db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(length(data)), 0) AS bytes FROM changes").get() as {
    n: number;
    bytes: number;
  };
  if (used.n >= HISTORY_LIMITS.changes || used.bytes + size > HISTORY_LIMITS.bytes) throw new HistoryFullError();
};

export interface Recorded<T> {
  result: T;
  /** Null for a dry run and for a change that changed nothing. */
  changeId: string | null;
  counts: Counts;
  sample: ReturnType<typeof sampleOf>;
}

class Rollback {
  constructor(readonly outcome: Recorded<unknown>) {}
}

/**
 * Runs `work` (synchronous, writing through `openUserDb`) in one transaction and keeps what it takes to
 * undo it. With `dryRun` everything is rolled back after counting, so the preview is exact.
 */
export const recordChange = <T>(
  userId: string,
  meta: { source: Source; action: string; dryRun?: boolean; undoes?: string },
  work: () => T
): Recorded<T> => {
  if (!meta.dryRun) pruneHistory(userId);
  const db = openUserDb(userId);
  try {
    return transaction(db, () => {
      const tables = trackedTables(db);
      startLog(db, tables);
      const result = work();
      const entries = readLog(db);
      const outcome: Recorded<T> = { result, changeId: null, counts: countsOf(entries), sample: sampleOf(entries) };
      if (meta.dryRun) throw new Rollback(outcome);
      // The triggers go before the history itself is written.
      for (const [table] of tables) {
        for (const event of ["insert", "update", "delete"]) db.exec(`DROP TRIGGER temp._log_${table}_${event}`);
      }
      db.exec("DROP TABLE temp._log");
      if (!entries.length) return outcome;
      const data = gzipSync(JSON.stringify(entries));
      room(db, data.length);
      outcome.changeId = randomUUID();
      db.prepare("INSERT INTO changes (id, created_at, source, action, counts, data, undoes) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
        outcome.changeId,
        Date.now(),
        meta.source,
        meta.action,
        JSON.stringify(outcome.counts),
        data,
        meta.undoes ?? null
      );
      // An older one-step undo of a manual edit could put deleted rows back half-way.
      forgetUndo(userId);
      return outcome;
    });
  } catch (error) {
    if (error instanceof Rollback) return error.outcome as Recorded<T>;
    throw error;
  }
};

/** To be asked before something that `noteImport` will record, so that it is not saved and then refused. */
export const assertHistoryRoom = (userId: string): void => room(openUserDb(userId), 1024);

/**
 * An import confirmed by an assistant. Its rows are not copied here: taking it back is undoing the
 * import, which `undoChange` does.
 */
export const noteImport = (userId: string, source: Source, importId: string, added: number): string => {
  const db = openUserDb(userId);
  const data = gzipSync("[]");
  const id = randomUUID();
  room(db, data.length);
  db.prepare("INSERT INTO changes (id, created_at, source, action, counts, data) VALUES (?, ?, ?, ?, ?, ?)").run(
    id,
    Date.now(),
    source,
    `${IMPORT_ACTION}${importId}`,
    JSON.stringify({ transactions: { added } }),
    data
  );
  return id;
};

const IMPORT_ACTION = "import:";

export const listChanges = (userId: string, now = Date.now()): Change[] =>
  (
    openUserDb(userId)
      .prepare(
        "SELECT id, created_at, source, action, counts, undone_at FROM changes WHERE created_at > ? ORDER BY created_at DESC, rowid DESC"
      )
      .all(now - TTL_MS) as unknown as { id: string; created_at: number; source: Source; action: string; counts: string; undone_at: number | null }[]
  ).map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    source: row.source,
    action: row.action,
    counts: JSON.parse(row.counts) as Counts,
    undoneAt: row.undone_at,
  }));

export const clearHistory = (userId: string): void => {
  openUserDb(userId).prepare("DELETE FROM changes").run();
};

export interface Conflict {
  table: string;
  id: Value;
  reason: "changed_later" | "deleted_later" | "exists_again" | "has_newer_rows" | "parent_gone";
}

export type UndoResult =
  | { ok: true; changeId: string | null; counts: Counts; sample: ReturnType<typeof sampleOf>; skipped: Conflict[] }
  | { ok: false; error: "not_found" | "already_undone" | "conflict"; conflicts?: Conflict[]; conflictCount?: number; laterChanges?: string[] };

interface Saved {
  id: string;
  action: string;
  data: Uint8Array;
  undone_at: number | null;
  undoes: string | null;
  rid: number;
}

const load = (userId: string, id: string): Saved | undefined =>
  openUserDb(userId)
    .prepare("SELECT id, action, data, undone_at, undoes, rowid AS rid FROM changes WHERE id = ? AND created_at > ?")
    .get(id, Date.now() - TTL_MS) as Saved | undefined;

const entriesOf = (saved: Saved): Entry[] => JSON.parse(gunzipSync(saved.data).toString("utf8")) as Entry[];

/** True when taking this change back deletes rows. */
export const undoDeletes = (userId: string, id: string): boolean => {
  const saved = load(userId, id);
  return saved !== undefined && (saved.action.startsWith(IMPORT_ACTION) || entriesOf(saved).some(([table, , before]) => !before && table !== "deleted_chats" && table !== "settings"));
};

/** Later changes, still in force, that wrote one of these rows. */
const laterChanges = (userId: string, after: number, conflicts: Conflict[]): string[] => {
  const wanted = new Set(conflicts.map((item) => `${item.table}\n${item.id}`));
  const later = openUserDb(userId)
    .prepare("SELECT id, data, undone_at, undoes, rowid AS rid FROM changes WHERE rowid > ? AND undone_at IS NULL AND undoes IS NULL ORDER BY rowid DESC LIMIT 50")
    .all(after) as unknown as Saved[];
  return later.filter((saved) => entriesOf(saved).some(([table, key]) => wanted.has(`${NAMES[table] ?? table}\n${key}`))).map((saved) => saved.id);
};

class Conflicts {
  constructor(readonly list: Conflict[]) {}
}

const revert = (db: Database, entries: Entry[], skip: boolean): Conflict[] => {
  const conflicts: Conflict[] = [];
  const rank = (table: string) => TRACKED.indexOf(table as (typeof TRACKED)[number]);
  const keys = new Map(trackedTables(db).map(([table, columns]) => [table, columns]));
  const current = (table: string, key: Value): Row | undefined =>
    db.prepare(`SELECT * FROM ${table} WHERE "${keys.get(table)!.key}" = ?`).get(key) as Row | undefined;
  const fail = (table: string, id: Value, reason: Conflict["reason"]) => void conflicts.push({ table: NAMES[table] ?? table, id, reason });
  const matches = (row: Row, expected: Row) => Object.entries(expected).every(([name, value]) => row[name] === value);
  const parentGone = (row: Row): boolean =>
    (typeof row.account_id === "string" && !current("accounts", row.account_id)) ||
    (typeof row.chat_id === "string" && !current("chats", row.chat_id));

  const insert = ([table, key, before]: Entry) => {
    if (current(table, key)) return fail(table, key, "exists_again");
    if (parentGone(before!)) return fail(table, key, "parent_gone");
    // Column names come from our own schema, never from input.
    const names = Object.keys(before!).filter((name) => keys.get(table)!.names.includes(name));
    try {
      db.prepare(`INSERT INTO ${table} (${names.map((name) => `"${name}"`).join(", ")}) VALUES (${names.map(() => "?").join(", ")})`).run(
        ...names.map((name) => before![name])
      );
    } catch {
      fail(table, key, "exists_again");
    }
  };
  const restore = ([table, key, before, after]: Entry) => {
    const row = current(table, key);
    if (!row) return fail(table, key, "deleted_later");
    if (!matches(row, after!)) return fail(table, key, "changed_later");
    if (parentGone(before!)) return fail(table, key, "parent_gone");
    const names = Object.keys(before!).filter((name) => keys.get(table)!.names.includes(name));
    db.prepare(`UPDATE ${table} SET ${names.map((name) => `"${name}" = ?`).join(", ")} WHERE "${keys.get(table)!.key}" = ?`).run(
      ...names.map((name) => before![name]),
      key
    );
  };
  const remove = ([table, key, , after]: Entry) => {
    const row = current(table, key);
    if (!row) return;
    // Reading a row or an import draft updates some of its columns; a setting saved again is no conflict.
    if (!matches(row, after!)) return fail(table, key, "changed_later");
    const children =
      table === "accounts"
        ? "SELECT 1 FROM transactions WHERE account_id = ?1 UNION ALL SELECT 1 FROM planned_transactions WHERE account_id = ?1"
        : table === "chats"
          ? "SELECT 1 FROM messages WHERE chat_id = ?1"
          : null;
    if (children && db.prepare(`SELECT 1 FROM (${children}) LIMIT 1`).get(key)) return fail(table, key, "has_newer_rows");
    db.prepare(`DELETE FROM ${table} WHERE "${keys.get(table)!.key}" = ?`).run(key);
  };

  const added = entries.filter(([, , before]) => !before).sort((a, b) => rank(b[0]) - rank(a[0]));
  const deleted = entries.filter(([, , , after]) => !after).sort((a, b) => rank(a[0]) - rank(b[0]));
  const changed = entries.filter(([, , before, after]) => before && after);
  const parents = new Set(["accounts", "chats"]);
  // A rule that replaced another one holds its pattern until it is removed.
  added.filter(([table]) => !parents.has(table)).forEach(remove);
  deleted.forEach(insert);
  changed.forEach(restore);
  added.filter(([table]) => parents.has(table)).forEach(remove);

  if (conflicts.length && !skip) throw new Conflicts(conflicts);
  return conflicts;
};

export const undoChange = (
  userId: string,
  id: string,
  { source, skipConflicts = false, dryRun = false }: { source: Source; skipConflicts?: boolean; dryRun?: boolean }
): UndoResult => {
  const saved = load(userId, id);
  if (!saved) return { ok: false, error: "not_found" };
  if (saved.undone_at !== null) return { ok: false, error: "already_undone" };
  try {
    const outcome = recordChange(userId, { source, action: "undo", dryRun, undoes: id }, () => {
      let skipped: Conflict[] = [];
      if (saved.action.startsWith(IMPORT_ACTION)) undoImport(userId, saved.action.slice(IMPORT_ACTION.length));
      else skipped = revert(openUserDb(userId), entriesOf(saved), skipConflicts);
      const mark = openUserDb(userId).prepare("UPDATE changes SET undone_at = ? WHERE id = ?");
      mark.run(Date.now(), id);
      // Undoing an undo puts the first change back in force.
      if (saved.undoes) mark.run(null, saved.undoes);
      return skipped;
    });
    return { ok: true, changeId: outcome.changeId, counts: outcome.counts, sample: outcome.sample, skipped: outcome.result.slice(0, 20) };
  } catch (error) {
    if (!(error instanceof Conflicts)) throw error;
    return {
      ok: false,
      error: "conflict",
      conflictCount: error.list.length,
      conflicts: error.list.slice(0, 20),
      laterChanges: laterChanges(userId, saved.rid, error.list),
    };
  }
};
