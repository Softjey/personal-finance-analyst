/**
 * One folder per run of one version: meta.json, one line per finished attempt in results.jsonl, and
 * a transcript per attempt. Lines already there are not run again (resume).
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Grade, Suite, ToolCall, Usage } from "./types.ts";
import { hashInt } from "./rng.ts";

export const RESULTS = path.resolve(import.meta.dirname, "../results");

export type Split = "dev" | "heldout";

/** About 30% of cases, chosen by their name alone, are kept out of sight while improving. */
export const splitOf = (id: string): Split => (hashInt(`split:${id}`) % 10 < 3 ? "heldout" : "dev");

export interface Line {
  id: string;
  rep: number;
  suite: Suite;
  area: string;
  lang: string;
  /** Analytics only: how deep the question goes. */
  level?: number;
  /** Words per answer. */
  words?: number;
  split: Split;
  grade: Grade;
  usage: Usage;
  costUsd?: number;
  ms: number;
  calls: number;
  turns: number;
  tools: Record<string, number>;
  judge?: number;
  /** Attempts lost to outages before this one. */
  infraRetries: number;
}

export interface Meta {
  label: string;
  source: string;
  driver: string;
  startedAt: string;
}

export const toolCounts = (calls: ToolCall[]): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const call of calls) counts[call.name] = (counts[call.name] ?? 0) + 1;
  return counts;
};

export const resultStore = (dir: string, meta: Meta) => {
  mkdirSync(path.join(dir, "transcripts"), { recursive: true });
  const metaFile = path.join(dir, "meta.json");
  if (!existsSync(metaFile)) writeFileSync(metaFile, `${JSON.stringify(meta, null, 2)}\n`);
  else {
    const before = JSON.parse(readFileSync(metaFile, "utf8")) as Meta;
    if (before.source !== meta.source || before.driver !== meta.driver) {
      throw new Error(`${dir} holds results of ${before.source} with ${before.driver}; use another --label.`);
    }
  }
  const file = path.join(dir, "results.jsonl");
  return {
    done: new Set(readLines(dir).map((line) => `${line.id}#${line.rep}`)),
    add: (line: Line, transcript: unknown[], answer: string) => {
      const name = `${line.id}.${line.rep}.json`.replace(/[^\w.-]/g, "_");
      // Held-out transcripts sit apart, so that nobody reads them by accident while improving.
      const folder = path.join(dir, "transcripts", line.split === "heldout" ? "heldout" : "");
      mkdirSync(folder, { recursive: true });
      writeFileSync(path.join(folder, name), JSON.stringify({ answer, grade: line.grade, transcript }, null, 1));
      appendFileSync(file, `${JSON.stringify(line)}\n`);
    },
  };
};

export const readLines = (dir: string): Line[] => {
  const file = path.join(dir, "results.jsonl");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .flatMap((text) => {
      try {
        return text ? [JSON.parse(text) as Line] : [];
      } catch {
        return []; // A line cut off by an interruption: that attempt runs again.
      }
    });
};

/** Writes new grades over the old ones; held-out checks keep no details. */
export const regradeAll = (dir: string, grade: (id: string, transcript: unknown[]) => Grade | undefined): number => {
  let changed = 0;
  const lines = readLines(dir).map((line) => {
    const folder = path.join(dir, "transcripts", line.split === "heldout" ? "heldout" : "");
    const file = path.join(folder, `${line.id}.${line.rep}.json`.replace(/[^\w.-]/g, "_"));
    if (!existsSync(file)) return line;
    const saved = JSON.parse(readFileSync(file, "utf8")) as { answer: string; grade: Grade; transcript: unknown[] };
    const again = grade(line.id, saved.transcript);
    if (!again) return line;
    const kept = line.split === "heldout" ? { ...again, checks: again.checks.map(({ name, score, weight }) => ({ name, score, weight })) } : again;
    if (kept.score !== line.grade.score) changed += 1;
    writeFileSync(file, JSON.stringify({ ...saved, grade: kept }, null, 1));
    return { ...line, grade: kept };
  });
  writeFileSync(path.join(dir, "results.jsonl"), lines.map((line) => `${JSON.stringify(line)}\n`).join(""));
  return changed;
};
