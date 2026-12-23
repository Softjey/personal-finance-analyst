// The only place where AI-written code runs: QuickJS (WASM) inside a worker thread.
import { Worker } from "node:worker_threads";

export interface SandboxRequest {
  /** Script that defines a function named `entry`; no imports or exports. */
  code: string;
  entry: string;
  /** JSON-serializable argument of the entry function. */
  input: unknown;
  /** Wall-clock limit of the run, excluding queueing and engine startup. */
  timeoutMs?: number;
  memoryBytes?: number;
  /** Who is asking (the user id). One owner runs one piece of code at a time and cannot fill the queue. */
  owner?: string;
}

export type SandboxResult =
  | { ok: true; value: unknown; logs: string[] }
  | { ok: false; error: string; line?: number; logs: string[] };

export const sandboxLimits = {
  concurrency: 2,
  maxQueue: 20,
  queueTimeoutMs: 15_000,
  ownerConcurrency: 1,
  /** Running and waiting runs of one owner together. */
  maxPerOwner: 4,
  maxCodeChars: 100_000,
  maxInputChars: 20_000_000,
  maxOutputChars: 20_000_000,
  maxTimeoutMs: 30_000,
  maxMemoryBytes: 256 * 1024 * 1024,
  minMemoryBytes: 8 * 1024 * 1024,
};

type WorkerAnswer = { logs: string[] } & (
  | { ok: true; json: string }
  | { ok: false; name: string; message: string; line?: number; timedOut: boolean }
);

type Waiter = { owner?: string; start: () => void };
type Queue = { active: number; waiting: Waiter[]; running: Map<string, number>; held: Map<string, number> };

// On globalThis so that separate server bundles of one process share the limit.
const globalState = globalThis as typeof globalThis & {
  __sandboxQueue?: Queue;
};
const queue: Queue = (globalState.__sandboxQueue ??= { active: 0, waiting: [], running: new Map(), held: new Map() });

const failure = (error: string, logs: string[] = [], line?: number): SandboxResult => ({ ok: false, error, line, logs });

function count(map: Map<string, number>, owner: string | undefined, step: 1 | -1): void {
  if (owner === undefined) return;
  const next = (map.get(owner) ?? 0) + step;
  if (next > 0) map.set(owner, next);
  else map.delete(owner);
}

const mayRun = (owner?: string) => owner === undefined || (queue.running.get(owner) ?? 0) < sandboxLimits.ownerConcurrency;

function occupy(owner?: string): void {
  queue.active++;
  count(queue.running, owner, 1);
}

/** Resolves to false when the queue or the owner's share of it is full, or the wait is too long. */
function acquire(owner?: string): Promise<boolean> {
  if (owner !== undefined && (queue.held.get(owner) ?? 0) >= sandboxLimits.maxPerOwner) return Promise.resolve(false);
  const free = queue.active < sandboxLimits.concurrency && mayRun(owner);
  if (!free && queue.waiting.length >= sandboxLimits.maxQueue) return Promise.resolve(false);
  count(queue.held, owner, 1);
  if (free) {
    occupy(owner);
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const waiter: Waiter = {
      owner,
      start: () => {
        clearTimeout(timer);
        occupy(owner);
        resolve(true);
      },
    };
    const timer = setTimeout(() => {
      queue.waiting.splice(queue.waiting.indexOf(waiter), 1);
      count(queue.held, owner, -1);
      resolve(false);
    }, sandboxLimits.queueTimeoutMs);
    queue.waiting.push(waiter);
  });
}

function release(owner?: string): void {
  queue.active--;
  count(queue.running, owner, -1);
  count(queue.held, owner, -1);
  // The oldest caller whose owner is not already running goes next.
  while (queue.active < sandboxLimits.concurrency) {
    const index = queue.waiting.findIndex((waiter) => mayRun(waiter.owner));
    if (index < 0) return;
    queue.waiting.splice(index, 1)[0].start();
  }
}

const clamp = (value: number, fallback: number, min: number, max: number) =>
  Number.isFinite(value) ? Math.min(Math.max(value, min), max) : fallback;

// JSON.parse creates an own "__proto__" key; a later merge of the result would follow it.
function parseOutput(json: string): unknown {
  if (!json.includes("__proto__") && !json.includes('"prototype"')) return JSON.parse(json);
  return JSON.parse(json, (key, value) =>
    key === "__proto__" || (key === "constructor" && value !== null && typeof value === "object" && Object.hasOwn(value, "prototype"))
      ? undefined
      : value,
  );
}

function execute(workerData: { timeoutMs: number; memoryBytes: number } & Record<string, unknown>): Promise<SandboxResult> {
  const { timeoutMs, memoryBytes } = workerData;
  const timedOut = `Execution timed out after ${timeoutMs} ms. Look for an infinite loop, a slow algorithm or a backtracking regular expression.`;
  const outOfMemory = `Out of memory (limit ${Math.round(memoryBytes / 1024 / 1024)} MB). Build fewer intermediate copies and strings.`;

  return new Promise((resolve) => {
    const worker = new Worker(new URL("./worker.mjs", import.meta.url), {
      workerData,
      env: {},
      execArgv: [],
      stdout: true,
      stderr: true,
      resourceLimits: { maxOldGenerationSizeMb: 512 },
    });
    worker.stdout.resume();
    worker.stderr.resume();

    let done = false;
    let timer: NodeJS.Timeout;
    const finish = (result: SandboxResult) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      // Resolve only once the thread is gone, so the slot really is free.
      const settle = () => resolve(result);
      worker.terminate().then(settle, settle);
    };
    const arm = (ms: number, message: string) => {
      clearTimeout(timer);
      timer = setTimeout(() => finish(failure(message)), ms);
    };
    arm(10_000, "The sandbox did not start in time");

    worker.on("message", (answer: WorkerAnswer | { ready: true }) => {
      // The interrupt handler inside QuickJS fires first and keeps the logs; this is the backstop.
      if ("ready" in answer) return arm(timeoutMs + 500, timedOut);
      if (answer.ok) {
        try {
          return finish({ ok: true, value: parseOutput(answer.json), logs: answer.logs });
        } catch {
          return finish(failure("The result is not valid JSON", answer.logs));
        }
      }
      const where = answer.line ? ` at line ${answer.line}` : "";
      const text = answer.timedOut
        ? timedOut
        : /out of memory/i.test(answer.message)
          ? outOfMemory
          : /stack (overflow|size exceeded)/i.test(answer.message)
            ? "Stack overflow: the recursion is too deep"
            : `${answer.name}: ${answer.message.slice(0, 2000)}`;
      finish(failure(text + where, answer.logs, answer.line));
    });
    worker.on("error", (error: Error & { code?: string }) => {
      finish(failure(error.code === "ERR_WORKER_OUT_OF_MEMORY" ? outOfMemory : `The sandbox crashed: ${error.message}`));
    });
    worker.on("exit", (exitCode) => finish(failure(`The sandbox stopped unexpectedly (exit code ${exitCode})`)));
  });
}

/** Runs untrusted code. Never rejects: every failure is `{ ok: false, error }`. */
export async function runSandboxed({
  code,
  entry,
  input,
  timeoutMs = 5_000,
  memoryBytes = 128 * 1024 * 1024,
  owner,
}: SandboxRequest): Promise<SandboxResult> {
  // `entry` is put into guest source, so it must be a plain identifier.
  if (typeof code !== "string") return failure("The code must be a string");
  if (!/^[A-Za-z_$][\w$]*$/.test(entry)) return failure(`Invalid entry function name: ${entry}`);
  if (code.length > sandboxLimits.maxCodeChars) return failure("The code is too long");

  if (!(await acquire(owner))) return failure("The server is busy running other code. Try again in a moment.");
  try {
    const json = JSON.stringify(input) ?? "null";
    if (json.length > sandboxLimits.maxInputChars) {
      return failure(`Input is too large: ${json.length} characters, limit ${sandboxLimits.maxInputChars}`);
    }
    return await execute({
      code,
      entry,
      input: json,
      timeoutMs: clamp(timeoutMs, 5_000, 1, sandboxLimits.maxTimeoutMs),
      memoryBytes: clamp(memoryBytes, 128 * 1024 * 1024, sandboxLimits.minMemoryBytes, sandboxLimits.maxMemoryBytes),
      maxOutputChars: sandboxLimits.maxOutputChars,
    });
  } catch (error) {
    return failure(`The sandbox failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    release(owner);
  }
}
