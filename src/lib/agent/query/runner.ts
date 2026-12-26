/**
 * Runs agent-written SQL over an in-memory copy of one user's data, in a short-lived process of its
 * own. A process, not a worker thread: SQLite runs native code that a thread cannot be stopped in,
 * while a process can always be killed, and its SQLite heap limit is its own.
 *
 * Defence: the child gets no environment variables, only the rows it may see; the database is in
 * memory; only SELECT is allowed by an authorizer (no ATTACH, PRAGMA, writes or extensions); and
 * string, expression and heap sizes are limited.
 */
import { spawn } from "node:child_process";

export interface QueryTable {
  name: string;
  /** [name, SQL type] */
  columns: [string, "TEXT" | "REAL" | "INTEGER"][];
  rows: (string | number | null)[][];
}

export type QueryResult =
  | { columns: string[]; rows: unknown[][]; truncated?: string }
  | { error: string };

export const QUERY_LIMITS = {
  queries: 10,
  sqlChars: 10_000,
  rows: 1000,
  defaultRows: 200,
  /** JSON characters of all results of one call. */
  outputChars: 50_000,
  /** One string or blob value. */
  valueChars: 1_000_000,
  timeoutMs: 5000,
  /** Loading the data into the child, before the time limit starts. */
  loadTimeoutMs: 20_000,
  heapBytes: 384 * 1024 * 1024,
  parallel: 2,
  waiting: 16,
  perUser: 1,
};

// Plain JavaScript given to `node -e`, so that no file has to be traced into the server build.
const SOURCE = String.raw`
const { DatabaseSync, constants: C } = require("node:sqlite");
const send = (value) => process.stdout.write(JSON.stringify(value) + "\n");
const chunks = [];
process.stdin.on("data", (chunk) => chunks.push(chunk));
process.stdin.on("end", () => {
  const { tables, queries, limits, maxRows } = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  const db = new DatabaseSync(":memory:", { allowExtension: false });
  db.exec("BEGIN");
  for (const table of tables) {
    const names = table.columns.map(([name, type]) => '"' + name + '" ' + type);
    db.exec('CREATE TABLE "' + table.name + '" (' + names.join(", ") + ")");
    const insert = db.prepare('INSERT INTO "' + table.name + '" VALUES (' + table.columns.map(() => "?").join(",") + ")");
    for (const row of table.rows) insert.run(...row);
  }
  db.exec("COMMIT");
  db.exec("PRAGMA hard_heap_limit = " + limits.heapBytes + "; PRAGMA temp_store = MEMORY; PRAGMA query_only = ON");
  Object.assign(db.limits, { length: limits.valueChars, sqlLength: limits.sqlChars, attach: 0, exprDepth: 100,
    compoundSelect: 50, likePatternLength: 1000, functionArg: 32 });
  const denied = new Set(["load_extension", "fts3_tokenizer"]);
  db.setAuthorizer((code, first, second) =>
    code === C.SQLITE_SELECT || code === C.SQLITE_READ || code === C.SQLITE_RECURSIVE ||
    (code === C.SQLITE_FUNCTION && !denied.has(String(second).toLowerCase())) ? C.SQLITE_OK : C.SQLITE_DENY);
  send({ ready: true });
  const onlyComments = /^(?:\s|;|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$))*$/;
  const leading = /^(?:\s|--[^\n]*\n|\/\*[\s\S]*?\*\/)*/;
  let room = limits.outputChars;
  for (const sql of queries) {
    try {
      if (!/^(select|with|values)\b/i.test(sql.replace(leading, ""))) throw new Error("Only SELECT (or WITH ... SELECT) statements are allowed.");
      const statement = db.prepare(sql);
      const used = statement.sourceSQL;
      if (!onlyComments.test(sql.slice(sql.indexOf(used) + used.length))) throw new Error("One statement per query: put the next one in another item of queries.");
      statement.setReturnArrays(true);
      const columns = statement.columns().map((column) => column.name);
      const rows = [];
      let truncated;
      for (const row of statement.iterate()) {
        if (rows.length >= maxRows) { truncated = "Cut at " + maxRows + " rows. Aggregate, filter, or page with LIMIT and OFFSET."; break; }
        const clean = row.map((value) => (value instanceof Uint8Array ? "<blob>" : typeof value === "number" && !Number.isInteger(value) ? Math.round(value * 1e6) / 1e6 : value));
        room -= JSON.stringify(clean).length;
        if (room < 0) { truncated = "Cut after " + rows.length + " rows: the results of one call are limited in size. Ask for fewer columns or rows."; break; }
        rows.push(clean);
      }
      send({ columns, rows, truncated });
    } catch (error) {
      const message = String((error && error.message) || error);
      send({ error: /not authorized|prohibited/i.test(message) ? "Not allowed: only reading the listed tables with SELECT." :
        /out of memory|too big/i.test(message) ? "The query needs too much memory. Narrow it (fewer joined rows, shorter strings)." : message.slice(0, 300) });
    }
  }
});
`;

type Slot = { active: number; waiting: (() => void)[]; users: Set<string> };
const slot = ((globalThis as { __querySlots?: Slot }).__querySlots ??= { active: 0, waiting: [], users: new Set() });

export class QueryBusyError extends Error {
  constructor() {
    super("Another query is still running. Try again in a few seconds.");
  }
}

const acquire = async (userId: string): Promise<() => void> => {
  if (slot.users.has(userId) || slot.waiting.length >= QUERY_LIMITS.waiting) throw new QueryBusyError();
  slot.users.add(userId);
  if (slot.active >= QUERY_LIMITS.parallel) await new Promise<void>((resolve) => slot.waiting.push(resolve));
  else slot.active++;
  return () => {
    slot.users.delete(userId);
    // The place passes to the next in line.
    const next = slot.waiting.shift();
    if (next) next();
    else slot.active--;
  };
};

const TIMEOUT = `Stopped after ${QUERY_LIMITS.timeoutMs / 1000} seconds. Make the query cheaper: filter before joining, avoid cross joins and endless recursion.`;
const CRASHED = "The query could not be completed; it probably needs too much memory.";

const execute = (tables: QueryTable[], queries: string[], maxRows: number): Promise<QueryResult[]> =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, ["--max-old-space-size=768", "--disable-warning=ExperimentalWarning", "-e", SOURCE], {
      env: {},
      stdio: ["pipe", "pipe", "ignore"],
    });
    const results: QueryResult[] = [];
    let buffer = "";
    let failure = CRASHED;
    let timer = setTimeout(() => stop(), QUERY_LIMITS.loadTimeoutMs);
    const stop = () => {
      failure = TIMEOUT;
      child.kill("SIGKILL");
    };
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      buffer += chunk;
      for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
        const line = JSON.parse(buffer.slice(0, end)) as QueryResult | { ready: true };
        buffer = buffer.slice(end + 1);
        if ("ready" in line) {
          clearTimeout(timer);
          timer = setTimeout(stop, QUERY_LIMITS.timeoutMs);
        } else results.push(line);
      }
    });
    child.stdin.on("error", () => {});
    const done = () => {
      clearTimeout(timer);
      // The statement that was running gets the reason; those after it did not run.
      if (results.length < queries.length) results.push({ error: failure });
      while (results.length < queries.length) results.push({ error: "Not run, because an earlier query was stopped." });
      resolve(results);
    };
    child.on("error", done);
    child.on("close", done);
    child.stdin.end(
      JSON.stringify({ tables, queries, maxRows, limits: { ...QUERY_LIMITS } })
    );
  });

export const runSql = async (userId: string, tables: () => Promise<QueryTable[]>, queries: string[], maxRows: number): Promise<QueryResult[]> => {
  const release = await acquire(userId);
  try {
    return await execute(await tables(), queries, Math.min(maxRows, QUERY_LIMITS.rows));
  } finally {
    release();
  }
};
