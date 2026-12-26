/** The text of a run's report and of a comparison. Held-out cases appear only in totals. */
import { bootstrap, compareScores, mean, type Interval } from "./stats.ts";
import type { Line, Split } from "./results.ts";

const percent = (value: number) => `${(value * 100).toFixed(1)}%`;
const interval = ({ mean: m, low, high, n }: Interval) => `${percent(m)}  [${percent(low)}, ${percent(high)}]  n=${n}`;

export const LEVELS = ["direct (old set)", "look-up", "combine", "explain", "model", "investigate", "long conversation"].map((name, n) => ({ n, name: `L${n} ${name}` }));

/** One number per case: the mean over its repetitions. */
export const byCase = (lines: Line[], value: (line: Line) => number = (line) => line.grade.score): Map<string, number> => {
  const groups = new Map<string, number[]>();
  for (const line of lines) groups.set(line.id, [...(groups.get(line.id) ?? []), value(line)]);
  return new Map([...groups].map(([id, values]) => [id, mean(values)]));
};

const scoreOf = (lines: Line[]) => bootstrap([...byCase(lines).values()]);
const passOf = (lines: Line[]) => bootstrap([...byCase(lines, (line) => (line.grade.pass ? 1 : 0)).values()]);
const areaOf = (line: Line) => `${line.suite}/${line.area}`;
const total = (lines: Line[], value: (line: Line) => number) => lines.reduce((sum, line) => sum + value(line), 0);
const tokens = (line: Line) => line.usage.input + line.usage.output + line.usage.cacheRead + line.usage.cacheWrite;

/** What a run costs, next to how good it is. Lower is better for all of them. */
const MEASURES: Record<string, (line: Line) => number> = {
  "tokens / run": tokens,
  "output tokens / run": (line) => line.usage.output,
  "seconds / run": (line) => line.ms / 1000,
  "tool calls / run": (line) => line.calls,
  "words / answer": (line) => line.words ?? 0,
};
const costs = (lines: Line[]) => Object.fromEntries(Object.entries(MEASURES).map(([name, measure]) => [name, mean(lines.map(measure))]));

export const formatReport = (label: string, lines: Line[]): string => {
  const out = [`# ${label}`, "", `${lines.length} runs, ${byCase(lines).size} cases. Score is 0-100%, with a 95% interval over cases.`, ""];
  for (const suite of [...new Set(lines.map((line) => line.suite))]) {
    const inSuite = lines.filter((line) => line.suite === suite);
    // For an import only a fully correct case is of use; a mostly right one still has to be checked by hand.
    const headline = [`fully correct   ${interval(passOf(inSuite))}`, `weighted score  ${interval(scoreOf(inSuite))}`];
    out.push(`## ${suite}`, "", ...(suite === "import" ? headline : headline.reverse()));
    for (const level of LEVELS) {
      const part = inSuite.filter((line) => line.level === level.n);
      if (!part.length) continue;
      const read = part.filter((line) => line.judge !== undefined);
      const useful = read.length ? `, usefulness ${percent(mean(read.map((line) => line.judge!)))}` : "";
      out.push(`${level.name}: score ${interval(scoreOf(part))}, fully correct ${percent(passOf(part).mean)}${useful}`);
    }
    for (const split of ["dev", "heldout"] as Split[]) {
      const part = inSuite.filter((line) => line.split === split);
      if (part.length) out.push(`${split === "dev" ? "dev     " : "heldout "}${interval(scoreOf(part))}`);
    }
    const judged = inSuite.filter((line) => line.judge !== undefined);
    if (judged.length) out.push(`usefulness and clarity ${percent(mean(judged.map((line) => line.judge!)))} (model judge, ${judged.length} runs)`);
    out.push("", "| area | score | 95% | cases |", "|---|---|---|---|");
    for (const area of [...new Set(inSuite.map(areaOf))].sort()) {
      const s = scoreOf(inSuite.filter((line) => areaOf(line) === area));
      out.push(`| ${area} | ${percent(s.mean)} | ${percent(s.low)} - ${percent(s.high)} | ${s.n} |`);
    }
    // What failed, for the cases developers may look at.
    const failed = new Map<string, number>();
    for (const line of inSuite.filter((l) => l.split === "dev")) {
      for (const check of line.grade.checks) if (check.score < 0.999) failed.set(check.name, (failed.get(check.name) ?? 0) + 1);
    }
    if (failed.size) out.push("", `Failed checks (dev): ${[...failed].sort((a, b) => b[1] - a[1]).map(([name, n]) => `${name} ${n}`).join(", ")}`);
    const worst = [...byCase(inSuite.filter((l) => l.split === "dev"))].filter(([, s]) => s < 0.999).sort((a, b) => a[1] - b[1]).slice(0, 15);
    if (worst.length) out.push("", `Weakest dev cases: ${worst.map(([id, s]) => `${id} ${Math.round(s * 100)}%`).join(", ")}`);
    out.push("");
  }
  out.push("## Cost", "");
  for (const [name, value] of Object.entries(costs(lines))) out.push(`${name}: ${Math.round(value).toLocaleString("en-US")}`);
  out.push(`total tokens: ${total(lines, tokens).toLocaleString("en-US")}`);
  const usd = total(lines, (line) => line.costUsd ?? 0);
  if (usd) out.push(`API-price equivalent: $${usd.toFixed(2)} (on a subscription nothing is billed per run)`);
  out.push(`attempts repeated after outages: ${total(lines, (line) => line.infraRetries)}`, "");
  return out.join("\n");
};

export const formatComparison = (beforeLabel: string, before: Line[], afterLabel: string, after: Line[]): string => {
  const shared = new Set([...byCase(before).keys()].filter((id) => byCase(after).has(id)));
  const a = before.filter((line) => shared.has(line.id));
  const b = after.filter((line) => shared.has(line.id));
  const out = [`# ${afterLabel} against ${beforeLabel}`, "", `${shared.size} cases in both, compared case by case.`, ""];
  const row = (name: string, keep: (line: Line) => boolean, whole = false) => {
    const x = a.filter(keep);
    const y = b.filter(keep);
    if (!x.length || !y.length) return;
    const value = whole ? (line: Line) => (line.grade.pass ? 1 : 0) : (line: Line) => line.grade.score;
    const d = compareScores(byCase(x, value), byCase(y, value));
    const points = (v: number) => `${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)}`;
    out.push(`| ${name} | ${percent(mean([...byCase(x, value).values()]))} | ${percent(mean([...byCase(y, value).values()]))} | ${points(d.mean)} [${points(d.low)}, ${points(d.high)}] | ${d.n} | **${d.verdict}** |`);
  };
  out.push("| | before | after | difference in points, 95% | cases | verdict |", "|---|---|---|---|---|---|");
  for (const suite of [...new Set(a.map((line) => line.suite))]) {
    row(`${suite} fully correct`, (line) => line.suite === suite, true);
    row(`${suite} score`, (line) => line.suite === suite);
    for (const level of LEVELS) row(level.name, (line) => line.suite === suite && line.level === level.n);
    row(`${suite} dev`, (line) => line.suite === suite && line.split === "dev");
    row(`${suite} heldout`, (line) => line.suite === suite && line.split === "heldout");
    for (const area of [...new Set(a.filter((l) => l.suite === suite).map(areaOf))].sort()) row(area, (line) => areaOf(line) === area);
  }
  out.push("", "Verdicts need at least 10 shared cases. With many areas, one can differ by chance: trust the totals first.", "");
  out.push("| cost, paired by case | before | after | difference, 95% | verdict |", "|---|---|---|---|---|");
  const whole = (v: number) => Math.round(v).toLocaleString("en-US");
  for (const suite of [...new Set(a.map((line) => line.suite))]) {
    for (const [name, measure] of Object.entries(MEASURES)) {
      const x = byCase(a.filter((line) => line.suite === suite), measure);
      const y = byCase(b.filter((line) => line.suite === suite), measure);
      const d = compareScores(x, y);
      const verdict = d.verdict === "better" ? "**more**" : d.verdict === "worse" ? "**less**" : "cannot tell";
      out.push(`| ${suite} ${name} | ${whole(mean([...x.values()]))} | ${whole(mean([...y.values()]))} | ${whole(d.mean)} [${whole(d.low)}, ${whole(d.high)}] | ${verdict} |`);
    }
  }
  return `${out.join("\n")}\n`;
};
