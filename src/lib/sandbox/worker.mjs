// Runs one piece of untrusted code in QuickJS. One worker per run: nothing is
// disposed, the parent terminates the whole thread after the answer.
import { parentPort, workerData } from "node:worker_threads";
import { newQuickJSWASMModuleFromVariant, newVariant, RELEASE_SYNC, shouldInterruptAfterDeadline } from "quickjs-emscripten";

const { code, entry, input, timeoutMs, memoryBytes, maxOutputChars } = workerData;

// console lives entirely inside the sandbox: no host function is exposed.
const CONSOLE = `(() => {
  const lines = [];
  let size = 0;
  const format = (v) => (typeof v === "string" ? v : JSON.stringify(v) ?? String(v));
  const log = (...args) => {
    if (lines.length >= 100 || size >= 10000) return;
    let line;
    try { line = args.map(format).join(" ").slice(0, 1000); } catch { line = "[unprintable]"; }
    size += line.length;
    lines[lines.length] = line;
  };
  globalThis.console = Object.freeze({ log, info: log, warn: log, error: log, debug: log });
  return lines;
})()`;

class GuestError extends Error {
  constructor(detail) {
    super("guest error");
    this.detail = detail;
  }
}

// Guest-controlled: may be huge, or an object that cannot be turned into a string.
function text(value) {
  try {
    return String(value).slice(0, 2000);
  } catch {
    return "[unprintable]";
  }
}

function describe(detail) {
  if (detail && typeof detail === "object" && "message" in detail) {
    const line = /code\.js:(\d+)/.exec(typeof detail.stack === "string" ? detail.stack : "")?.[1];
    return { name: text(detail.name), message: text(detail.message), line: line ? Number(line) : undefined };
  }
  // QuickJS cannot always build an error object when memory is exhausted.
  return { name: "Error", message: detail == null ? "out of memory" : `thrown: ${String(JSON.stringify(detail)).slice(0, 500)}` };
}

// The real memory limit is the size of the WASM heap: under Emscripten, QuickJS does not know
// how big its allocations are, so setMemoryLimit only rejects single oversized ones.
// The engine itself starts with 256 pages of 64 KiB.
const wasmMemory = new WebAssembly.Memory({ initial: 256, maximum: 256 + Math.ceil(memoryBytes / 65536) });
const QuickJS = await newQuickJSWASMModuleFromVariant(newVariant(RELEASE_SYNC, { wasmMemory }));
parentPort.postMessage({ ready: true });

let context;
let logHandle;
let deadline = Infinity;

function unwrap(result) {
  if (result.error) throw new GuestError(context.dump(result.error));
  return result.value;
}

function readLogs() {
  const logs = [];
  try {
    const length = context.getNumber(context.getProp(logHandle, "length"));
    for (let i = 0; i < Math.min(length, 100); i++) {
      const line = context.getProp(logHandle, i);
      if (context.typeof(line) === "string") logs.push(context.getString(line).slice(0, 1000));
    }
  } catch {
    // Logs are best effort after a failure.
  }
  return logs;
}

function run() {
  const runtime = QuickJS.newRuntime();
  runtime.setMemoryLimit(memoryBytes);
  runtime.setMaxStackSize(256 * 1024);
  deadline = Date.now() + timeoutMs;
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(deadline));
  context = runtime.newContext();

  logHandle = unwrap(context.evalCode(CONSOLE, "console.js"));
  // Taken before user code runs, so it cannot replace them.
  const parse = unwrap(context.evalCode("JSON.parse", "host.js"));
  const stringify = unwrap(context.evalCode("JSON.stringify", "host.js"));

  unwrap(context.evalCode(code, "code.js"));
  const fn = unwrap(context.evalCode(`typeof ${entry} === "function" ? ${entry} : null`, "host.js"));
  if (context.typeof(fn) !== "function") {
    throw new GuestError({ name: "Error", message: `The code must define a function named "${entry}"` });
  }

  const argument = unwrap(context.callFunction(parse, context.undefined, context.newString(input)));
  let result = unwrap(context.callFunction(fn, context.undefined, argument));

  unwrap(runtime.executePendingJobs());
  const state = context.getPromiseState(result);
  if (state.type === "pending") {
    throw new GuestError({ name: "Error", message: `The promise returned by "${entry}" never settled (timers and I/O do not exist here)` });
  }
  if (state.type === "rejected") throw new GuestError(context.dump(state.error));
  if (!state.notAPromise) result = state.value;

  const json = unwrap(context.callFunction(stringify, context.undefined, result));
  if (context.typeof(json) !== "string") {
    throw new GuestError({ name: "Error", message: `"${entry}" must return a JSON value, got ${context.typeof(result)}` });
  }
  const length = context.getNumber(context.getProp(json, "length"));
  if (length > maxOutputChars) {
    throw new GuestError({ name: "Error", message: `Output is too large: ${length} characters, limit ${maxOutputChars}` });
  }
  return context.getString(json);
}

let answer;
try {
  answer = { ok: true, json: run() };
} catch (error) {
  const failure = error instanceof GuestError ? describe(error.detail) : { name: text(error.name), message: text(error.message) };
  answer = { ok: false, ...failure, timedOut: Date.now() >= deadline };
}
parentPort.postMessage({ ...answer, logs: readLogs() });
