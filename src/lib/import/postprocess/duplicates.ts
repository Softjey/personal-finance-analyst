import { compareText, dayNumber, normalizeText, toMinor } from "./normalize";

export interface DedupRow {
  id: string;
  accountId: string;
  date: string;
  amount: number;
  currency: string;
  description: string;
  balanceAfter?: number;
  externalId?: string;
  /** Tells apart rows whose description is generic ("Transfer"). */
  counterparty?: string;
}

export interface IncomingRow extends DedupRow {
  /** Rows of one file are never duplicates of each other. */
  fileId: string;
}

export interface DuplicateResult {
  /** Safe to drop: `of` is the stored or earlier incoming row. */
  duplicates: { id: string; of: string; reason: "external_id" | "exact" }[];
  /** Ask the user: probably the same transaction. */
  possible: { id: string; of: string; reason: "text_differs" | "balance_differs" | "id_differs" | "date_shift" }[];
  unique: string[];
}

const DATE_SHIFT_DAYS = 2;
/** Banks reuse per-statement sequence numbers, so an equal id only counts for nearby dates. */
const EXTERNAL_ID_DAYS = 5;
const TEXT_SIMILARITY = 0.5;
/** Caps the fuzzy search inside one bucket of equal amounts, keeping the run linear. */
const SCAN_LIMIT = 50;

interface Entry {
  row: DedupRow;
  day: number;
  text: string;
  balance: number | undefined;
  party: string;
  group: string;
}

const toEntry = (row: DedupRow): Entry => ({
  row,
  day: dayNumber(row.date) ?? 0,
  text: normalizeText(row.description),
  balance: row.balanceAfter === undefined ? undefined : toMinor(row.balanceAfter),
  party: normalizeText(row.counterparty),
  group: `${row.accountId}|${row.currency}|${toMinor(row.amount)}`,
});

const compareEntries = (a: Entry, b: Entry): number =>
  a.day - b.day ||
  compareText(a.group, b.group) ||
  compareText(a.text, b.text) ||
  compareText(a.party, b.party) ||
  (a.balance ?? 0) - (b.balance ?? 0) ||
  compareText(a.row.externalId ?? "", b.row.externalId ?? "") ||
  compareText(a.row.id, b.row.id);

/** Of two normalized descriptions. */
export const similarText = (a: string, b: string): boolean => {
  if (!a || !b) return false;
  if (` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `)) return true;
  const left = new Set(a.split(" "));
  const right = new Set(b.split(" "));
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared / (left.size + right.size - shared) >= TEXT_SIMILARITY;
};

const keys = {
  external: (entry: Entry): string => `E|${entry.group}|${entry.row.externalId}`,
  balance: (entry: Entry, day: number): string => `B|${entry.group}|${day}|${entry.balance}`,
  text: (entry: Entry, day: number): string => `T|${entry.group}|${day}|${entry.text}`,
  day: (entry: Entry, day: number): string => `D|${entry.group}|${day}`,
};

/** Rows already known, indexed several ways. One row can be claimed once per incoming file. */
class Pool {
  private readonly buckets = new Map<string, Entry[]>();
  private cursors = new Map<string, number>();
  private claimed = new Set<Entry>();
  /** Buckets with the current file's claimed rows removed, made once they get in the way. */
  private open = new Map<string, Entry[]>();

  add(entry: Entry): void {
    const own = [keys.text(entry, entry.day), keys.day(entry, entry.day)];
    if (entry.balance !== undefined) own.push(keys.balance(entry, entry.day));
    if (entry.row.externalId) own.push(keys.external(entry));
    for (const key of own) {
      const bucket = this.buckets.get(key);
      if (bucket) bucket.push(entry);
      else this.buckets.set(key, [entry]);
    }
  }

  startFile(): void {
    this.cursors = new Map();
    this.claimed = new Set();
    this.open = new Map();
  }

  take(key: string, accepts: (candidate: Entry) => boolean): Entry | undefined {
    const bucket = this.open.get(key) ?? this.buckets.get(key);
    if (!bucket) return undefined;
    let start = this.cursors.get(key) ?? 0;
    while (start < bucket.length && this.claimed.has(bucket[start])) start += 1;
    this.cursors.set(key, start);
    let stale = 0;
    let hit: Entry | undefined;
    for (let i = start, seen = 0; !hit && i < bucket.length && seen < SCAN_LIMIT; i += 1) {
      const candidate = bucket[i];
      if (this.claimed.has(candidate)) {
        stale += 1;
        continue;
      }
      seen += 1;
      if (accepts(candidate)) hit = candidate;
    }
    if (hit) this.claimed.add(hit);
    // Claimed rows behind an unclaimed one would otherwise be walked again on every call.
    if (stale > SCAN_LIMIT) {
      this.open.set(key, bucket.filter((candidate) => !this.claimed.has(candidate)));
      this.cursors.delete(key);
    }
    return hit;
  }
}

const idsConflict = (a: Entry, b: Entry): boolean =>
  Boolean(a.row.externalId && b.row.externalId) && a.row.externalId !== b.row.externalId;

const partiesConflict = (a: Entry, b: Entry): boolean => a.party !== "" && b.party !== "" && a.party !== b.party;

const balancesConflict = (a: Entry, b: Entry): boolean =>
  a.balance !== undefined && b.balance !== undefined && a.balance !== b.balance;

const nearby = (a: Entry, b: Entry): boolean => Math.abs(a.day - b.day) <= EXTERNAL_ID_DAYS;

/** An equal id is proof only with a second sign: some banks just number the rows of each statement. */
const sameRecord = (a: Entry, b: Entry): boolean =>
  nearby(a, b) && !balancesConflict(a, b) && (a.day === b.day || a.balance !== undefined && a.balance === b.balance || similarText(a.text, b.text));

interface Pass {
  kind: "duplicate" | "possible";
  run: (pool: Pool, entry: Entry) => { of: Entry; reason: string } | undefined;
}

const found = (of: Entry | undefined, reason: string): { of: Entry; reason: string } | undefined => (of ? { of, reason } : undefined);

/** Strongest evidence first: every row gets a chance at a pass before weaker passes claim candidates. */
const PASSES: Pass[] = [
  {
    kind: "duplicate",
    run: (pool, entry) =>
      entry.row.externalId
        ? found(pool.take(keys.external(entry), (other) => sameRecord(entry, other)), "external_id")
        : undefined,
  },
  {
    kind: "duplicate",
    run: (pool, entry) =>
      entry.balance !== undefined
        ? found(pool.take(keys.balance(entry, entry.day), (other) => other.text === entry.text && !idsConflict(entry, other) && !partiesConflict(entry, other)), "exact")
        : undefined,
  },
  {
    kind: "duplicate",
    run: (pool, entry) =>
      found(
        pool.take(
          keys.text(entry, entry.day),
          (other) =>
            !idsConflict(entry, other) && !partiesConflict(entry, other) && (entry.balance === undefined || other.balance === undefined),
        ),
        "exact",
      ),
  },
  {
    kind: "possible",
    run: (pool, entry) => {
      const sameBalance = entry.balance === undefined ? undefined : pool.take(keys.balance(entry, entry.day), () => true);
      if (sameBalance) return { of: sameBalance, reason: idsConflict(entry, sameBalance) ? "id_differs" : "text_differs" };
      const sameText = pool.take(keys.text(entry, entry.day), () => true);
      if (sameText) return { of: sameText, reason: idsConflict(entry, sameText) ? "id_differs" : "balance_differs" };
      return found(pool.take(keys.day(entry, entry.day), () => true), "text_differs");
    },
  },
  {
    kind: "possible",
    run: (pool, entry) => {
      if (entry.row.externalId) {
        const sameId = pool.take(keys.external(entry), (other) => nearby(entry, other));
        if (sameId) return { of: sameId, reason: sameId.day === entry.day ? "balance_differs" : "date_shift" };
      }
      for (let shift = 1; shift <= DATE_SHIFT_DAYS; shift += 1) {
        for (const day of [entry.day - shift, entry.day + shift]) {
          const other = pool.take(keys.day(entry, day), (candidate) => similarText(entry.text, candidate.text));
          if (other) return { of: other, reason: "date_shift" };
        }
      }
      return undefined;
    },
  },
];

/** Finds incoming rows already stored or present in another file of the same batch. */
export const findDuplicates = (incoming: IncomingRow[], existing: DedupRow[]): DuplicateResult => {
  const result: DuplicateResult = { duplicates: [], possible: [], unique: [] };
  const pool = new Pool();
  for (const entry of existing.map(toEntry).sort(compareEntries)) pool.add(entry);

  const files = new Map<string, Entry[]>();
  for (const row of incoming) {
    const list = files.get(row.fileId);
    if (list) list.push(toEntry(row));
    else files.set(row.fileId, [toEntry(row)]);
  }
  const ordered = [...files]
    .map(([fileId, entries]) => ({ fileId, entries: entries.sort(compareEntries) }))
    .sort((a, b) => a.entries[0].day - b.entries[0].day || compareText(a.fileId, b.fileId));

  for (const { entries } of ordered) {
    pool.startFile();
    let remaining = entries;
    const kept: Entry[] = [];
    for (const pass of PASSES) {
      const unresolved: Entry[] = [];
      for (const entry of remaining) {
        const hit = pass.run(pool, entry);
        if (!hit) unresolved.push(entry);
        else {
          const match = { id: entry.row.id, of: hit.of.row.id, reason: hit.reason };
          if (pass.kind === "duplicate") result.duplicates.push(match as DuplicateResult["duplicates"][number]);
          else {
            result.possible.push(match as DuplicateResult["possible"][number]);
            kept.push(entry);
          }
        }
      }
      remaining = unresolved;
    }
    for (const entry of remaining) result.unique.push(entry.row.id);
    // Added only now, so a file never matches itself.
    for (const entry of [...kept, ...remaining]) pool.add(entry);
  }
  return result;
};
