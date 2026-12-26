import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { claudeArgs, readEvents } from "../lib/agent/claude";
import { runPool } from "../lib/pool";
import { readLines, resultStore, splitOf, type Line } from "../lib/results";
import { formatComparison, formatReport } from "../lib/report";
import { bootstrap, compareScores } from "../lib/stats";
import { FatalError, InfraError, type AgentRequest } from "../lib/types";

const request: AgentRequest = { prompt: "p", systemPrompt: "s", mcpUrl: "http://x", token: "t", cwd: "/tmp/x", builtinTools: [], timeoutMs: 1, maxTurns: 1 };

describe("statistics", () => {
  const scores = (values: number[]) => new Map(values.map((v, i) => [`c${i}`, v]));
  const base = Array.from({ length: 30 }, (_, i) => (i % 3 ? 1 : 0.4));

  it("gives an interval around the mean", () => {
    const { mean, low, high } = bootstrap(base);
    expect(low).toBeLessThan(mean);
    expect(high).toBeGreaterThan(mean);
  });
  it("says better, worse or cannot tell from paired differences", () => {
    expect(compareScores(scores(base), scores(base.map((v) => Math.min(1, v + 0.2)))).verdict).toBe("better");
    expect(compareScores(scores(base), scores(base.map((v) => v - 0.2))).verdict).toBe("worse");
    expect(compareScores(scores(base), scores(base)).verdict).toBe("cannot tell");
    expect(compareScores(scores(base), scores(base.map((v, i) => v + (i % 2 ? 0.1 : -0.1)))).verdict).toBe("cannot tell");
    expect(compareScores(scores([0, 0]), scores([1, 1])).verdict).toBe("cannot tell");
  });
});

describe("the job pool", () => {
  it("retries outages only, counts them apart and gives up on one job without stopping", async () => {
    const tries = new Map<string, number>();
    const result = await runPool(
      ["ok", "flaky", "down"],
      async (job) => {
        const n = (tries.get(job) ?? 0) + 1;
        tries.set(job, n);
        if (job === "down" || (job === "flaky" && n === 1)) throw new InfraError("overloaded");
      },
      { parallel: 2, retries: 2, backoffMs: 0 }
    );
    expect(result).toMatchObject({ finished: 2, infraFailures: 1, infraRetries: 3 });
    expect(tries.get("ok")).toBe(1);
  });
  it("stops everything at a fatal or unexpected error", async () => {
    let ran = 0;
    const work = async () => {
      ran += 1;
      throw new FatalError("signed out");
    };
    await expect(runPool([1, 2, 3, 4], work, { parallel: 1 })).rejects.toThrow("signed out");
    expect(ran).toBe(1);
  });
});

describe("results", () => {
  const line = (id: string, score: number, rep = 0): Line => ({
    id, rep, suite: "analytics", area: "spending", lang: "uk", split: splitOf(id),
    grade: { score, pass: score === 1, checks: [{ name: "figures", score, weight: 1 }] },
    usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 }, ms: 1000, calls: 2, turns: 3, tools: {}, infraRetries: 0,
  });

  it("remembers what is done, so that an interrupted run goes on", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "pfa-eval-test-"));
    try {
      const meta = { label: "a", source: "HEAD", driver: "fake", startedAt: "now" };
      resultStore(dir, meta).add(line("q1", 1), [], "answer");
      expect(resultStore(dir, meta).done.has("q1#0")).toBe(true);
      expect(readLines(dir)).toHaveLength(1);
      expect(() => resultStore(dir, { ...meta, source: "other" })).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("keeps about a third of the cases held out, and never names one in a report", () => {
    const ids = Array.from({ length: 200 }, (_, i) => `case-${i}`);
    const held = ids.filter((id) => splitOf(id) === "heldout");
    expect(held.length).toBeGreaterThan(40);
    expect(held.length).toBeLessThan(80);
    const lines = ids.map((id) => line(id, 0.5));
    const report = `${formatReport("a", lines)}${formatComparison("a", lines, "b", lines)}`;
    expect(report).toContain("cannot tell");
    for (const id of held) expect(report).not.toMatch(new RegExp(`${id}\\b`));
  });
});

describe("the Claude Code driver", () => {
  const init = (tools: string[], servers = ["finance"]) => ({ type: "system", subtype: "init", session_id: "s", tools, mcp_servers: servers.map((name) => ({ name, status: "connected" })) });
  const done = { type: "result", subtype: "success", is_error: false, result: "42", session_id: "s", num_turns: 2, total_cost_usd: 0.1, usage: { input_tokens: 3, output_tokens: 4 } };

  it("uses only our server, no built-in tools and no settings", () => {
    const args = claudeArgs(request, "/tmp/m.json");
    expect(args.join(" ")).toContain("--model claude-sonnet-5-6");
    expect(args).toContain("--strict-mcp-config");
    expect(args[args.indexOf("--tools") + 1]).toBe("");
    expect(args[args.indexOf("--setting-sources") + 1]).toBe("");
  });
  it("reads calls, tokens and the answer from the events", () => {
    const events = [
      init(["mcp__finance__summarize"]),
      { type: "assistant", message: { content: [{ type: "tool_use", id: "1", name: "mcp__finance__summarize", input: {} }] } },
      { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "1", is_error: true }] } },
      done,
    ];
    expect(readEvents(events, request, "")).toMatchObject({ text: "42", sessionId: "s", turns: 2, calls: [{ name: "summarize", error: true }], usage: { input: 3, output: 4 } });
  });
  it("refuses a run that sees anything of this computer", () => {
    expect(() => readEvents([init(["Bash"]), done], request, "")).toThrow(FatalError);
    expect(() => readEvents([init([], ["finance", "claude.ai Gmail"]), done], request, "")).toThrow(FatalError);
  });
  it("tells a lost login, an outage and a hit limit apart", () => {
    const failed = (text: string) => ({ ...done, is_error: true, result: text });
    expect(() => readEvents([failed("Failed to authenticate: this login reached its time limit")], request, "")).toThrow(FatalError);
    expect(() => readEvents([failed("API Error: 529 Overloaded")], request, "")).toThrow(InfraError);
    expect(() => readEvents([], request, "socket hang up")).toThrow(InfraError);
    expect(readEvents([{ ...done, subtype: "error_max_turns", is_error: true }], request, "").limitHit).toBe("max_turns");
  });
});
