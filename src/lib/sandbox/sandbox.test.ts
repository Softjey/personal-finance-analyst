import { afterEach, describe, expect, it } from "vitest";
import { runSandboxed, sandboxLimits, type SandboxRequest } from ".";

const run = (code: string, options: Partial<SandboxRequest> = {}) =>
  runSandboxed({ code, entry: "main", input: null, ...options });

async function errorOf(code: string, options: Partial<SandboxRequest> = {}) {
  const result = await run(code, options);
  if (result.ok) throw new Error(`expected a failure, got ${JSON.stringify(result.value)?.slice(0, 200)}`);
  return result;
}

const defaults = { ...sandboxLimits };
afterEach(() => void Object.assign(sandboxLimits, defaults));

describe("runSandboxed", () => {
  it("runs sync and async entry functions and collects logs", async () => {
    const sync = await run(`const main = (x) => { console.log("got", x); return { sum: x.a + x.b, text: "Żółć" }; }`, {
      input: { a: 1, b: 2 },
    });
    expect(sync).toEqual({ ok: true, value: { sum: 3, text: "Żółć" }, logs: ['got {"a":1,"b":2}'] });
    expect(await run(`async function main() { await null; return [1]; }`)).toMatchObject({ ok: true, value: [1] });
  });

  it("reports syntax and runtime errors with a line", async () => {
    expect(await errorOf("function main() {\n  return (;\n}")).toMatchObject({ line: 2, error: expect.stringContaining("SyntaxError") });
    const thrown = await errorOf("function main() {\n  console.log('a');\n  return missing.x;\n}");
    expect(thrown).toMatchObject({ line: 3, logs: ["a"], error: expect.stringContaining("ReferenceError") });
    expect((await errorOf("async function main() {\n  throw new Error('boom');\n}")).error).toContain("boom");
    expect((await errorOf("function main() { throw 'plain'; }")).error).toContain("plain");
  });

  it("explains a missing entry, a non-JSON result and a bad entry name", async () => {
    expect((await errorOf("const x = 1")).error).toContain('function named "main"');
    expect((await errorOf("function main() {}")).error).toContain("must return a JSON value");
    expect((await errorOf("function main() { return 1n; }")).error).toContain("BigInt");
    expect((await errorOf("", { entry: "a;b" })).error).toContain("Invalid entry");
  });

  it("stops an infinite loop, keeping the logs", async () => {
    const started = Date.now();
    const result = await errorOf("function main() { console.log('start'); for (;;) {} }", { timeoutMs: 300 });
    expect(result.error).toContain("timed out");
    expect(result.logs).toEqual(["start"]);
    expect(Date.now() - started).toBeLessThan(3000);
    expect((await errorOf("async function main() { for (;;) await null; }", { timeoutMs: 300 })).error).toContain("timed out");
  });

  it("fails a promise that never resolves", async () => {
    expect((await errorOf("function main() { return new Promise(() => {}); }")).error).toContain("never settled");
  });

  it("survives memory bombs and deep recursion", async () => {
    const memoryBytes = 32 * 1024 * 1024;
    for (const code of [
      "function main() { const a = []; for (;;) a.push(new Array(1e5).fill(1)); }",
      "function main() { let s = 'x'; for (;;) s += s; }",
      "function main() { const a = []; for (;;) a.push({ a }); }",
    ]) {
      expect((await errorOf(code, { memoryBytes })).error).toMatch(/Out of memory|string too long|invalid string length/i);
    }
    expect((await errorOf("function main() { return main(); }")).error).toContain("Stack overflow");
    const nested = "function main() { let a = []; for (let i = 0; i < 1e5; i++) a = [a]; return a; }";
    expect((await run(nested, { memoryBytes })).ok).toBe(false);
  });

  it("bounds the total memory, not only single allocations", async () => {
    const result = await run(
      `function main() {
        const kept = [];
        try { while (kept.length < 100) kept.push(new ArrayBuffer(1e7)); } catch {}
        const count = kept.length;
        kept.length = 0;
        return count;
      }`,
      { memoryBytes: 32 * 1024 * 1024 },
    );
    expect(result.ok && result.value).toBeLessThanOrEqual(4);
  });

  it("bounds error texts and falls back to defaults for unusable limits", async () => {
    const huge = await errorOf("function main() { const e = new Error('m'.repeat(1e6)); e.name = 'n'.repeat(1e6); throw e; }");
    expect(huge.error.length).toBeLessThan(5000);
    expect((await errorOf("function main() { throw { name: 'X', message: { toString: 1, valueOf: 1 } }; }")).error).toContain("unprintable");
    for (const bad of [Number.NaN, -1, 0]) {
      expect((await run("function main() { return 1; }", { memoryBytes: bad })).ok).toBe(true);
    }
    expect((await run("function main() { return 1; }", { timeoutMs: Number.NaN })).ok).toBe(true);
    expect((await errorOf(undefined as unknown as string)).error).toContain("must be a string");
  });

  it("kills catastrophic regex backtracking", async () => {
    const result = await errorOf("function main() { return /^(a+)+$/.test('a'.repeat(40) + 'b'); }", { timeoutMs: 300 });
    expect(result.error).toContain("timed out");
  });

  it("caps code, input, output and logs", async () => {
    Object.assign(sandboxLimits, { maxOutputChars: 1000, maxInputChars: 1000, maxCodeChars: 1000 });
    expect((await errorOf("function main() { return 'x'.repeat(5000); }")).error).toContain("Output is too large");
    expect((await errorOf("function main() {}", { input: "x".repeat(5000) })).error).toContain("Input is too large");
    expect((await errorOf("x".repeat(5000))).error).toContain("too long");
    const logged = await run("function main() { for (let i = 0; i < 1e4; i++) console.log('y'.repeat(5000)); return 1; }");
    expect(logged.ok).toBe(true);
    expect(logged.logs.join("").length).toBeLessThanOrEqual(11_000);
  });

  it("exposes nothing from the host", async () => {
    const result = await run(`function main() {
      const F = (function () {}).constructor;
      const names = ["process", "require", "module", "fetch", "setTimeout", "setInterval", "XMLHttpRequest", "WebSocket", "Buffer", "std", "os"];
      return {
        direct: names.filter((n) => typeof globalThis[n] !== "undefined"),
        viaConstructor: F("return typeof process + typeof require")(),
        viaConsole: console.log.constructor("return typeof process")(),
      };
    }`);
    expect(result).toMatchObject({ ok: true, value: { direct: [], viaConstructor: "undefinedundefined", viaConsole: "undefined" } });
    for (const code of ["async function main() { await import('node:fs'); }", "import fs from 'node:fs'; function main() {}"]) {
      expect((await run(code)).ok).toBe(false);
    }
  });

  it("does not let the returned JSON or guest overrides pollute the host", async () => {
    const result = await run(`function main() {
      Object.prototype.polluted = 1;
      JSON.stringify = () => "hijacked";
      return JSON.parse('{"__proto__":{"admin":true},"constructor":{"prototype":{"admin":true}},"a":{"__proto__":{"admin":true}}}');
    }`);
    expect(result).toEqual({ ok: true, value: { a: {} }, logs: [] });
    expect(Object.getPrototypeOf((result as { value: object }).value)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("isolates parallel runs", async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => run("function main(i) { globalThis.n = (globalThis.n || 0) + 1; return [i, n]; }", { input: i })),
    );
    expect(results.map((r) => r.ok && r.value)).toEqual(Array.from({ length: 8 }, (_, i) => [i, 1]));
  });

  it("rejects when the queue is full or the wait is too long", async () => {
    Object.assign(sandboxLimits, { concurrency: 1, maxQueue: 1, queueTimeoutMs: 100 });
    const loop = "function main() { for (;;) {} }";
    const [first, second, third] = await Promise.all([1, 2, 3].map(() => errorOf(loop, { timeoutMs: 500 })));
    expect(first.error).toContain("timed out");
    expect(second.error).toContain("busy");
    expect(third.error).toContain("busy");
    expect((await run("function main() { return 1; }")).ok).toBe(true);
  });

  it("does not let one owner starve the others", async () => {
    Object.assign(sandboxLimits, { maxPerOwner: 3 });
    const loop = "function main() { for (;;) {} }";
    const finished: string[] = [];
    const greedy = [1, 2, 3, 4].map(() =>
      errorOf(loop, { owner: "a", timeoutMs: 800 }).then((result) => {
        finished.push("a");
        return result.error;
      }),
    );
    const other = run("function main() { return 1; }", { owner: "b" }).then((result) => {
      finished.push("b");
      return result;
    });
    expect((await other).ok).toBe(true);
    const errors = await Promise.all(greedy);
    expect(errors.filter((error) => error.includes("busy"))).toHaveLength(1);
    // "b" got the second slot at once: before any of the three looping runs of "a" ended.
    expect(finished.slice(0, 2)).toEqual(["a", "b"]);
    expect((await run("function main() { return 1; }", { owner: "a" })).ok).toBe(true);
  });

  it("handles 50k rows", async () => {
    const rows = Array.from({ length: 50_000 }, (_, i) => [
      `2026-01-${String((i % 28) + 1).padStart(2, "0")}`,
      `Synthetic shop ${i % 500}`,
      `-${(i % 900) / 7},50`,
      "PLN",
    ]);
    const code = `function parse(file) {
      return { transactions: file.rows.map(([date, description, amount, currency]) =>
        ({ date, description, amount: Number(amount.replace(",", ".").replace(/\\.(?=.*\\.)/g, "")), currency })) };
    }`;
    const started = performance.now();
    const result = await runSandboxed({ code, entry: "parse", input: { rows }, timeoutMs: 20_000 });
    console.info(`50k rows: ${Math.round(performance.now() - started)} ms`);
    expect(result.ok && (result.value as { transactions: unknown[] }).transactions.length).toBe(50_000);
  }, 30_000);
});
