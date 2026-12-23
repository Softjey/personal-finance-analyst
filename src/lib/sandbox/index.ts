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
}

export type SandboxResult =
  | { ok: true; value: unknown; logs: string[] }
  | { ok: false; error: string; line?: number; logs: string[] };

export const sandboxLimits = {
  concurrency: 2,
  maxQueue: 20,
  queueTimeoutMs: 15_000,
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

// On globalThis so that separate server bundles of one process share the limit.
const globalState = globalThis as typeof globalThis & {
  __sandboxQueue?: { active: number; waiting: (() => void)[] };
};
const queue = (globalState.__sandboxQueue ??= { active: 0, waiting: [] });

const failure = (error: string, logs: string[] = [], line?: number): SandboxResult => ({ ok: false, error, line, logs });

/** Resolves to false when the queue is full or the wait is too long. */
function acquire(): Promise<boolean> {
  if (queue.active < sandboxLimits.concurrency) {
    queue.active++;
    return Promise.resolve(true);
  }
  if (queue.waiting.length >= sandboxLimits.maxQueue) return Promise.resolve(false);
  return new Promise((resolve) => {
    const start = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      queue.waiting.splice(queue.waiting.indexOf(start), 1);
      resolve(false);
    }, sandboxLimits.queueTimeoutMs);
    queue.waiting.push(start);
  });
}

function release(): void {
  const next = queue.waiting.shift();
  if (next) next(); // the slot passes to the next caller
  else queue.active--;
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
}: SandboxRequest): Promise<SandboxResult> {
  // `entry` is put into guest source, so it must be a plain identifier.
  if (typeof code !== "string") return failure("The code must be a string");
  if (!/^[A-Za-z_$][\w$]*$/.test(entry)) return failure(`Invalid entry function name: ${entry}`);
  if (code.length > sandboxLimits.maxCodeChars) return failure("The code is too long");

  if (!(await acquire())) return failure("The server is busy running other code. Try again in a moment.");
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
    release();
  }
}
