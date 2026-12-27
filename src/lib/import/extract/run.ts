import { Worker } from "node:worker_threads";
import { ExtractError, LIMITS, workerLimits, type ExtractedFile, type ExtractErrorCode } from "./types.ts";

type Answer = { ok: true; file: ExtractedFile } | { ok: false; code: ExtractErrorCode; pages?: number };

// On globalThis so that separate server bundles of one process share the limit.
const globalState = globalThis as typeof globalThis & {
  __extractQueue?: { active: number; waiting: (() => void)[] };
};
const queue = (globalState.__extractQueue ??= { active: 0, waiting: [] });

async function acquire(): Promise<void> {
  if (queue.active < workerLimits.concurrency) {
    queue.active++;
    return;
  }
  if (queue.waiting.length >= workerLimits.maxQueue) throw new ExtractError("busy");
  await new Promise<void>((resolve, reject) => {
    const start = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      queue.waiting.splice(queue.waiting.indexOf(start), 1);
      reject(new ExtractError("busy"));
    }, workerLimits.queueTimeoutMs);
    queue.waiting.push(start);
  });
}

function release(): void {
  const next = queue.waiting.shift();
  if (next) next(); // the slot passes to the next caller
  else queue.active--;
}

function execute(name: string, bytes: Uint8Array): Promise<ExtractedFile> {
  return new Promise((resolve, reject) => {
    // Turbopack bundles the worker only when this expression is written exactly like this.
    const worker = new Worker(new URL("./worker.ts", import.meta.url), {
      env: {},
      stdout: true,
      stderr: true,
      resourceLimits: { maxOldGenerationSizeMb: workerLimits.heapMb },
    });
    // Parser libraries print warnings that can quote the file.
    worker.stdout.resume();
    worker.stderr.resume();

    let done = false;
    const startRss = process.memoryUsage.rss();
    const finish = (answer: Answer) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearInterval(watchdog);
      // Settle only once the thread is gone, so the slot really is free.
      const settle = () => (answer.ok ? resolve(answer.file) : reject(new ExtractError(answer.code, answer.pages)));
      worker.terminate().then(settle, settle);
    };
    const timer = setTimeout(() => finish({ ok: false, code: "timeout" }), workerLimits.timeoutMs);
    const watchdog = setInterval(() => {
      if (process.memoryUsage.rss() - startRss > workerLimits.memoryGrowthBytes) finish({ ok: false, code: "too_big" });
    }, 50);

    worker.on("message", (answer: Answer) => finish(answer));
    worker.on("error", (error: Error & { code?: string }) =>
      finish({ ok: false, code: error.code === "ERR_WORKER_OUT_OF_MEMORY" ? "too_big" : "corrupt" }),
    );
    worker.on("exit", () => finish({ ok: false, code: "corrupt" }));

    // A private copy, so that transferring it does not detach the caller's buffer.
    const copy = new Uint8Array(bytes);
    worker.postMessage({ name, bytes: copy }, [copy.buffer]);
  });
}

/**
 * Turns uploaded bytes into rows, in a worker thread with wall-clock and memory limits:
 * a hostile file costs one thread, not the server. Rejects with `ExtractError`.
 */
export async function extractFile(name: string, bytes: Uint8Array): Promise<ExtractedFile> {
  if (bytes.length > LIMITS.fileBytes) throw new ExtractError("too_big");
  if (bytes.length === 0) throw new ExtractError("empty");
  await acquire();
  try {
    return await execute(name, bytes);
  } finally {
    release();
  }
}
