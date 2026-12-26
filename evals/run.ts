/** `node evals/run.ts run|compare|report|list`. See README.md. */
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { actionEvalCases } from "./actions/suite.ts";
import { analyticsCases } from "./analytics/suite.ts";
import { importCases } from "./import/suite.ts";
import { claudeDriver } from "./lib/agent/claude.ts";
import { fakeDriver, type FakeQuality } from "./lib/agent/fake.ts";
import { prepareVersion, startSandbox } from "./lib/app.ts";
import { runPool } from "./lib/pool.ts";
import { formatComparison, formatReport } from "./lib/report.ts";
import { readLines, regradeAll, RESULTS, resultStore, splitOf, toolCounts, type Split } from "./lib/results.ts";
import type { AgentDriver, EvalCase } from "./lib/types.ts";

const USAGE = `node evals/run.ts run [--ref HEAD | --folder dir] [--label name] [--suite analytics|import|actions|all]
    [--short] [--levels 1,2,3,4,5,6] [--split dev|heldout|all] [--only id,id] [--reps 3] [--parallel 3] [--max-runs 1000]
    [--agent claude|fake|fake-wrong|fake-nonsense|builtin] [--judge] [--with-files] [--timeout 600]
node evals/run.ts report <label>
node evals/run.ts regrade <label>
node evals/run.ts compare <before-label> <after-label>
node evals/run.ts list [--suite ...]`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    ref: { type: "string" },
    folder: { type: "string" },
    label: { type: "string" },
    suite: { type: "string", default: "all" },
    short: { type: "boolean", default: false },
    split: { type: "string", default: "all" },
    levels: { type: "string", default: "1,2,3,4,5,6" },
    only: { type: "string" },
    reps: { type: "string" },
    parallel: { type: "string", default: "3" },
    "max-runs": { type: "string", default: "1000" },
    agent: { type: "string", default: "claude" },
    judge: { type: "boolean", default: false },
    "with-files": { type: "boolean", default: false },
    timeout: { type: "string", default: "600" },
  },
});

const driverFor = (name: string): AgentDriver => {
  if (name === "claude") return claudeDriver;
  const quality = ({ fake: "good", builtin: "builtin", "fake-wrong": "wrong", "fake-nonsense": "nonsense" } as Record<string, FakeQuality>)[name];
  if (!quality) throw new Error(`Unknown --agent ${name}`);
  return fakeDriver(quality);
};

const casesFor = (): EvalCase[] => {
  const timeoutMs = Number(values.timeout) * 1000;
  const all = [
    ...(["analytics", "all"].includes(values.suite) ? analyticsCases({ judge: values.judge, timeoutMs, maxTurns: 40 }) : []),
    ...(["import", "all"].includes(values.suite) ? importCases({ withFiles: values["with-files"], timeoutMs: timeoutMs * 2, maxTurns: 100 }) : []),
    // Asked for by name: the tools that change data are not in every version yet.
    ...(values.suite === "actions" ? actionEvalCases({ timeoutMs, maxTurns: 60 }) : []),
  ];
  const only = values.only?.split(",");
  const levels = values.levels.split(",").map(Number);
  return all.filter(
    (c) => (!only || only.includes(c.id)) && (only || c.level === undefined || levels.includes(c.level)) && (!values.short || c.short) && (values.split === "all" || splitOf(c.id) === (values.split as Split))
  );
};

const run = async () => {
  const driver = driverFor(values.agent);
  const cases = casesFor();
  const source = values.folder ?? values.ref ?? "HEAD";
  const reps = Number(values.reps ?? (values.short || driver !== claudeDriver ? 1 : 3));
  if (cases.length === 0) throw new Error("No case matches.");
  const broken = await driver.check?.();
  if (broken) throw new Error(broken);

  console.log(`Preparing ${source} (a new version is built once, which takes a few minutes)`);
  const version = prepareVersion(source, values.label);
  const label = `${version.label}${values.label ? "" : `-${values.agent}`}`;
  const dir = path.join(RESULTS, label);
  const store = resultStore(dir, { label, source, driver: driver.name, startedAt: new Date().toISOString() });
  const pending = Array.from({ length: reps }, (_, rep) => cases.map((c) => ({ c, rep })))
    .flat()
    .filter(({ c, rep }) => !store.done.has(`${c.id}#${rep}`));
  const jobs = pending.slice(0, Number(values["max-runs"]));
  console.log(`${jobs.length} runs to do (${pending.length - jobs.length} over --max-runs, ${reps * cases.length - pending.length} already done)`);
  if (jobs.length === 0) return finish(dir);

  const sandbox = await startSandbox(version);
  const stop = () => void sandbox.stop().finally(() => process.exit(130));
  process.once("SIGINT", stop);
  try {
    let n = 0;
    const outcome = await runPool(
      jobs,
      async ({ c, rep }, retries) => {
        const attempt = await c.run(sandbox, driver);
        const split = splitOf(c.id);
        store.add(
          {
            id: c.id,
            rep,
            suite: c.suite,
            area: c.area,
            lang: c.lang,
            level: c.level,
            words: attempt.words,
            split,
            grade: split === "heldout" ? { ...attempt.grade, checks: attempt.grade.checks.map(({ name, score, weight }) => ({ name, score, weight })) } : attempt.grade,
            usage: attempt.usage,
            costUsd: attempt.costUsd,
            ms: attempt.ms,
            calls: attempt.calls.length,
            turns: attempt.turns,
            tools: toolCounts(attempt.calls),
            judge: attempt.judge,
            infraRetries: retries,
          },
          attempt.transcript,
          attempt.answer
        );
        n += 1;
        console.log(`[${n}/${jobs.length}] ${split === "heldout" ? "(held out)" : c.id} ${Math.round(attempt.grade.score * 100)}%`);
      },
      { parallel: Number(values.parallel) }
    );
    if (outcome.infraRetries || outcome.infraFailures) {
      console.log(`Outages: ${outcome.infraRetries} retried, ${outcome.infraFailures} runs given up (run again to fill them).`);
      for (const error of new Set(outcome.errors)) console.log(`  ${error}`);
    }
  } finally {
    process.removeListener("SIGINT", stop);
    await sandbox.stop();
  }
  finish(dir);
};

const finish = (dir: string) => {
  const report = formatReport(path.basename(dir), readLines(dir));
  writeFileSync(path.join(dir, "report.md"), report);
  console.log(`\n${report}\nSaved in ${dir}`);
};

const resultDir = (label: string | undefined): string => {
  const dir = path.join(RESULTS, label ?? "");
  if (!label || !existsSync(path.join(dir, "results.jsonl"))) throw new Error(`No results for "${label}" in ${RESULTS}`);
  return dir;
};

// After a grader is corrected: the same replies, graded again, without a model.
const regrade = (label: string | undefined) => {
  const dir = resultDir(label);
  const cases = new Map(analyticsCases({ judge: false, timeoutMs: 0, maxTurns: 0 }).map((c) => [c.id, c]));
  console.log(`${regradeAll(dir, (id, transcript) => cases.get(id)?.regrade?.(transcript))} grades changed`);
  finish(dir);
};

const main = async () => {
  const [command, ...rest] = positionals;
  if (command === "run") await run();
  else if (command === "regrade") regrade(rest[0]);
  else if (command === "report") finish(resultDir(rest[0]));
  else if (command === "compare") console.log(formatComparison(rest[0], readLines(resultDir(rest[0])), rest[1], readLines(resultDir(rest[1]))));
  else if (command === "list") for (const c of casesFor()) console.log(`${c.suite}\t${splitOf(c.id)}\t${c.short ? "short" : ""}\t${c.id}`);
  else console.log(USAGE);
};

await main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
