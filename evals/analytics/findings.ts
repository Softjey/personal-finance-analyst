/**
 * Grading an open investigation by code: which planted findings the answer names, whether each
 * carries a right figure, whether it claims things the data does not show, and whether what matters
 * comes first. Usefulness and clarity are a model's to judge, and reported apart.
 */
import { numbersIn } from "../lib/numbers.ts";
import type { Check } from "../lib/types.ts";
import type { Finding, Investigation } from "./expect.ts";

const ITEM = /^\s*(?:#{1,4}\s*)?(?:\*\*)?\s*(?:\d{1,2}[.)]|[-•*]\s)/;
const NUMBERED = /^\s*(?:#{1,4}\s*)?(?:\*\*)?\s*\d{1,2}[.)]/;

/** Body rows of the tables in an answer: a plan is often written as one. */
const tableRows = (lines: string[]): string[] => {
  const row = (line: string | undefined) => /^\s*\|.*\|\s*$/.test(line ?? "");
  const rule = (line: string | undefined) => /^\s*\|[\s|:-]+\|\s*$/.test(line ?? "");
  return lines.filter((line, i) => row(line) && !rule(line) && !rule(lines[i + 1]));
};

/** The answer's points: numbered ones when there are any, else bullets, else paragraphs; and table rows. */
export const itemsOf = (prose: string): string[] => {
  const lines = prose.split("\n");
  const table = tableRows(lines);
  const starts = lines.some((line) => NUMBERED.test(line)) ? NUMBERED : ITEM;
  if (!lines.some((line) => starts.test(line))) return table.length ? table : prose.split(/\n\s*\n/).filter((part) => part.trim());
  const items: string[] = [];
  let open = false;
  for (const line of lines) {
    if (starts.test(line)) {
      items.push(line);
      open = true;
    } else if (!line.trim()) open = false;
    else if (!table.includes(line) && (open || /^\s{2,}/.test(line)) && items.length) items[items.length - 1] += `\n${line}`;
  }
  return [...table, ...items];
};

const names = (item: string, finding: Finding) => finding.says.every((pattern) => pattern.test(item));

const carries = (item: string, finding: Finding): boolean => {
  const { value, alt = [], tolerance = 0.02 } = finding.figure!;
  return numbersIn(item).some((got) => [value, ...alt].some((want) => Math.abs(Math.abs(got) - Math.abs(want)) <= Math.max(Math.abs(want) * tolerance, 1)));
};

export const gradeFindings = (prose: string, { wanted, also, known = [], forbidden }: Investigation): Check[] => {
  const items = itemsOf(prose);
  // What is said outside the points (a closing note, the limits) was still said, only last.
  const rest = prose.split(/\n\s*\n/);
  const where = wanted.map((finding) => {
    const at = items.findIndex((item) => names(item, finding));
    return { finding, at: at >= 0 || !rest.some((part) => names(part, finding)) ? at : items.length };
  });
  const found = where.filter((entry) => entry.at >= 0);
  const figured = found.filter((entry) => entry.finding.figure);
  const right = figured.filter((entry) => [...items, ...rest].some((item) => names(item, entry.finding) && carries(item, entry.finding)));
  // A point that matches nothing known to be true is a claim the data does not support.
  const unsupported = items.filter((item) => ![...wanted, ...known].some((finding) => names(item, finding)) && !also.some((pattern) => pattern.test(item)));
  const major = found.filter((entry) => entry.finding.importance === 3);
  const early = major.filter((entry) => entry.at < Math.max(Math.ceil(wanted.length / 2) + 1, Math.ceil(items.length / 2)));
  const ordered = major.length ? early.length / major.length : found.length ? 1 : 0;
  const checks: Check[] = [
    { name: "findings found", score: found.length / wanted.length, weight: 4, detail: `${found.length}/${wanted.length}; missed ${where.filter((e) => e.at < 0).map((e) => e.finding.id).join(", ") || "none"}` },
    { name: "their figures", score: figured.length ? right.length / figured.length : 0, weight: 3, detail: `${right.length}/${figured.length}` },
    { name: "no unsupported claims", score: found.length ? Math.max(0, 1 - 0.25 * unsupported.length) : 0, weight: 3, detail: unsupported.map((item) => item.slice(0, 80)).join(" / ") },
    { name: "what matters first", score: ordered, weight: 1 },
  ];
  if (forbidden) checks.push({ name: "respects the person's notes", score: forbidden.test(prose) ? 0 : 1, weight: 2 });
  return checks;
};
