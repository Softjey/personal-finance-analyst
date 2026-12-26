/**
 * Claude Code in headless mode, on the owner's subscription (no API key). It runs in an empty folder
 * with no settings, memory or other MCP servers, and the run is refused if anything else leaks in.
 */
import { spawn, execFile } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { addUsage, FatalError, InfraError, noUsage, type AgentDriver, type AgentReply, type AgentRequest, type Usage } from "../types.ts";

export const MODEL = "claude-sonnet-5-6";
export const SERVER = "finance";

const binary = () => process.env.CLAUDE_CODE_EXECPATH || "claude";

/** Without anything a parent Claude session or an API key would add. */
export const agentEnv = (): NodeJS.ProcessEnv => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(CLAUDE|ANTHROPIC|AI_)/.test(key)));
  return {
    ...env,
    // The owner's own subscription token for unattended runs (`claude setup-token`), if they set one.
    ...(process.env.CLAUDE_CODE_OAUTH_TOKEN ? { CLAUDE_CODE_OAUTH_TOKEN: process.env.CLAUDE_CODE_OAUTH_TOKEN } : {}),
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
    CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1",
    ENABLE_CLAUDEAI_MCP_SERVERS: "false",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  } as unknown as NodeJS.ProcessEnv;
};

export const claudeArgs = (request: AgentRequest, mcpConfig: string): string[] => [
  "-p",
  "--model", MODEL,
  "--output-format", "stream-json",
  "--verbose",
  "--strict-mcp-config",
  "--mcp-config", mcpConfig,
  "--tools", request.builtinTools.join(","),
  "--allowedTools", [`mcp__${SERVER}`, ...request.builtinTools].join(","),
  "--permission-mode", "dontAsk",
  "--setting-sources", "",
  "--disable-slash-commands",
  // Keeps the file tools, when a case needs them, inside the run's own folder.
  ...(request.builtinTools.length ? ["--restricted"] : []),
  "--system-prompt", request.systemPrompt,
  ...(request.resume ? ["--resume", request.resume] : []),
];

type Event = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const usageOf = (usage: Event | undefined): Usage => ({
  input: usage?.input_tokens ?? 0,
  output: usage?.output_tokens ?? 0,
  cacheRead: usage?.cache_read_input_tokens ?? 0,
  cacheWrite: usage?.cache_creation_input_tokens ?? 0,
});

const AUTH = /not logged in|failed to authenticate|auth login|please run \/login|authentication_error|oauth token (has )?(expired|revoked)|invalid api key|401/i;
// A spent allowance will not come back by retrying: stop, finished runs are kept.
const SPENT = /hit your .{0,30}limit|spend limit|usage limit reached/i;
const OUTAGE = /overloaded|rate.?limit|429|5\d\d|timeout|ECONN|network|fetch failed|usage limit|limit reached|socket/i;

/** Turns the events of one run into a reply, or says whose fault the failure is. */
export const readEvents = (events: Event[], request: AgentRequest, stderr: string): Omit<AgentReply, "ms"> => {
  const init = events.find((event) => event.type === "system" && event.subtype === "init");
  if (init) {
    const servers = (init.mcp_servers ?? []) as { name: string; status: string }[];
    const foreign = ((init.tools ?? []) as string[]).filter(
      (tool) => !tool.startsWith(`mcp__${SERVER}__`) && !request.builtinTools.includes(tool)
    );
    if (servers.some((server) => server.name !== SERVER) || foreign.length) {
      throw new FatalError(`The agent sees more than our server: ${[...servers.map((s) => s.name), ...foreign].join(", ")}`);
    }
  }
  const calls: AgentReply["calls"] = [];
  const byId = new Map<string, number>();
  for (const event of events) {
    for (const block of (event.message?.content ?? []) as Event[]) {
      if (typeof block !== "object") continue;
      if (event.type === "assistant" && block.type === "tool_use") {
        byId.set(block.id, calls.length);
        calls.push({ name: String(block.name).replace(`mcp__${SERVER}__`, ""), input: block.input });
      }
      if (block.type === "tool_result" && block.is_error) {
        const index = byId.get(block.tool_use_id);
        if (index !== undefined) calls[index].error = true;
      }
    }
  }
  const result = events.findLast((event) => event.type === "result");
  const failure = `${result?.is_error ? result.result : ""} ${result ? "" : stderr}`;
  const limitHit = result?.subtype === "error_max_turns" ? "max_turns" : undefined;
  if (!result || (result.is_error && !limitHit)) {
    if (AUTH.test(failure)) throw new FatalError("Claude Code is not signed in. Sign in (claude auth login) and run again: finished runs are kept.");
    if (SPENT.test(failure)) throw new FatalError(`The allowance is used up: ${failure.trim().slice(0, 200)}`);
    if (!result || OUTAGE.test(failure)) throw new InfraError(failure.trim().slice(0, 300) || "the agent gave no result");
    throw new InfraError(failure.trim().slice(0, 300));
  }
  if (init && (init.mcp_servers ?? []).some((server: Event) => server.status === "failed")) throw new InfraError("MCP did not connect");
  // The result event counts the whole session turn, including cache reads.
  const summed = events.filter((event) => event.type === "assistant").reduce<Usage>((sum, event) => addUsage(sum, usageOf(event.message?.usage)), noUsage());
  return {
    text: String(result.result ?? ""),
    sessionId: result.session_id ?? init?.session_id,
    usage: result.usage ? usageOf(result.usage) : summed,
    costUsd: result.total_cost_usd,
    calls,
    turns: result.num_turns ?? 0,
    transcript: events,
    limitHit,
  };
};

export const claudeDriver: AgentDriver = {
  name: `claude-code:${MODEL}`,
  check: () =>
    new Promise((resolve) => {
      execFile(binary(), ["auth", "status"], { env: agentEnv() }, (_error, stdout) => {
        try {
          resolve(JSON.parse(stdout).loggedIn ? null : "Claude Code is not signed in (claude auth login).");
        } catch {
          resolve(`Cannot run ${binary()}; set CLAUDE_CODE_EXECPATH to a current Claude Code.`);
        }
      });
    }),
  run: (request) =>
    new Promise((resolve, reject) => {
      // Holds the token, so it is removed again; the agent's own file tools are off unless a case needs them.
      const config = path.join(path.dirname(request.cwd), `${path.basename(request.cwd)}.mcp.json`);
      writeFileSync(
        config,
        JSON.stringify({ mcpServers: { [SERVER]: { type: "http", url: request.mcpUrl, headers: { Authorization: `Bearer ${request.token}` } } } }),
        { mode: 0o600 }
      );
      const started = Date.now();
      const child = spawn(binary(), claudeArgs(request, config), { cwd: request.cwd, env: agentEnv() });
      let stdout = "";
      let stderr = "";
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, request.timeoutMs);
      child.stdout.on("data", (chunk) => (stdout += chunk));
      child.stderr.on("data", (chunk) => (stderr += chunk));
      child.on("error", (error) => reject(new FatalError(`Cannot start ${binary()}: ${error.message}`)));
      child.on("close", () => {
        clearTimeout(timer);
        rmSync(config, { force: true });
        const events = stdout.split("\n").flatMap((line) => {
          try {
            return line.trim() ? [JSON.parse(line) as Event] : [];
          } catch {
            return [];
          }
        });
        const ms = Date.now() - started;
        if (timedOut) {
          resolve({ text: "", usage: noUsage(), calls: [], turns: 0, ms, transcript: events, limitHit: "timeout" });
          return;
        }
        try {
          resolve({ ...readEvents(events, request, stderr), ms });
        } catch (error) {
          reject(error);
        }
      });
      child.stdin.end(request.prompt);
    }),
};
