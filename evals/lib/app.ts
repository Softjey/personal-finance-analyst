/** An isolated copy of one version of the app: its own build, data folder, server and users. */
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { mcpClient, type McpClient } from "./mcp.ts";
import { FatalError, InfraError } from "./types.ts";

export const REPO = path.resolve(import.meta.dirname, "../..");
/** The day the app under test believes it is; the synthetic data ends before it. */
export const EVAL_NOW = "2026-12-10T12:00:00Z";
const CACHE = process.env.EVAL_CACHE_DIR ?? path.join(homedir(), ".cache", "pfa-evals");
const PORTS = { from: Number(process.env.EVAL_PORT_FROM ?? 3505), to: Number(process.env.EVAL_PORT_TO ?? 3519) };

export interface Version {
  /** Used in file names. */
  label: string;
  source: string;
  dir: string;
}

const git = (args: string[]): string => execFileSync("git", ["-C", REPO, ...args], { encoding: "utf8" }).trim();

const sh = (command: string, args: string[], cwd: string): void => {
  try {
    execFileSync(command, args, { cwd, stdio: "pipe", maxBuffer: 64 * 1024 * 1024, env: cleanEnv() });
  } catch (error) {
    const output = (error as { stdout?: Buffer }).stdout?.toString().slice(-3000) ?? "";
    throw new FatalError(`${command} ${args.join(" ")} failed in ${cwd}\n${output}`);
  }
};

/** Nothing of this computer's AI setup reaches the app under test. */
const cleanEnv = (): NodeJS.ProcessEnv => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(AI_|ANTHROPIC|OPENAI|CLAUDE|NODE_ENV)/.test(key)));
  return { ...env, NEXT_TELEMETRY_DISABLED: "1" } as unknown as NodeJS.ProcessEnv;
};

const installDependencies = (dir: string): void => {
  const same = (file: string) =>
    existsSync(path.join(REPO, file)) && readFileSync(path.join(REPO, file), "utf8") === readFileSync(path.join(dir, file), "utf8");
  if (same("package-lock.json") && existsSync(path.join(REPO, "node_modules")) && process.platform === "darwin") {
    sh("cp", ["-Rc", path.join(REPO, "node_modules"), path.join(dir, "node_modules")], dir);
  } else sh("npm", ["ci"], dir);
};

const build = (dir: string): void => {
  installDependencies(dir);
  // On a shared computer, EVAL_BUILD_LOCK names a lock file so that only one build runs at a time.
  const lock = process.env.EVAL_BUILD_LOCK;
  if (lock) sh("lockf", ["-k", lock, "env", "BUILD_STANDALONE=1", "npm", "run", "build"], dir);
  else sh("env", ["BUILD_STANDALONE=1", "npm", "run", "build"], dir);
};

const copySources = (from: string, to: string): void => {
  cpSync(from, to, {
    recursive: true,
    filter: (file) => !/(^|\/)(node_modules|\.next|\.git|data|evals)$/.test(path.relative(from, file)),
  });
};

/** A git ref (cached by commit) or a folder (built anew each time). */
export const prepareVersion = (source: string, label?: string): Version => {
  mkdirSync(CACHE, { recursive: true });
  const folder = existsSync(path.join(source, "package.json")) ? path.resolve(source) : null;
  const commit = folder ? null : git(["rev-parse", "--verify", `${source}^{commit}`]);
  const key = commit ?? `folder-${createHash("sha256").update(folder!).digest("hex").slice(0, 12)}`;
  const dir = path.join(CACHE, key);
  const version = { label: label ?? (commit ? commit.slice(0, 10) : path.basename(folder!)), source, dir };
  if (commit && existsSync(path.join(dir, ".next/standalone/server.js"))) return version;

  const work = `${dir}.tmp-${process.pid}`;
  rmSync(work, { recursive: true, force: true });
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(work);
  if (commit) {
    const archive = path.join(work, "..", `${path.basename(work)}.tar`);
    git(["archive", "--format=tar", "-o", archive, commit]);
    sh("tar", ["-xf", archive, "-C", work], work);
    rmSync(archive);
    rmSync(path.join(work, "evals"), { recursive: true, force: true });
  } else copySources(folder!, work);
  // Built where it will stay: the build records absolute paths.
  renameSync(work, dir);
  build(dir);
  return version;
};

const freePort = async (): Promise<number> => {
  for (let port = PORTS.from; port <= PORTS.to; port += 1) {
    const free = await new Promise<boolean>((resolve) => {
      const probe = createServer()
        .once("error", () => resolve(false))
        .listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
    });
    if (free) return port;
  }
  throw new FatalError(`No free port between ${PORTS.from} and ${PORTS.to}`);
};

export interface User {
  token: string;
  mcp: McpClient;
  /** A request as this user's browser would send it. */
  api: (route: string, init?: { method?: string; json?: unknown; form?: FormData }) => Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

export interface Sandbox {
  version: Version;
  url: string;
  mcpUrl: string;
  /** A new account, with the data of an account export when given. */
  createUser: (options?: { data?: object; lang?: "uk" | "en" | "pl"; access?: "write" | "full" }) => Promise<User>;
  stop: () => Promise<void>;
}

const waitForHealth = async (url: string, server: ChildProcess, log: () => string): Promise<void> => {
  for (let i = 0; i < 300; i += 1) {
    if (server.exitCode !== null) break;
    const ok = await fetch(`${url}/api/health`).then((response) => response.ok, () => false);
    if (ok) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  server.kill();
  throw new FatalError(`The app did not start:\n${log().slice(-2000)}`);
};

export const startSandbox = async (version: Version): Promise<Sandbox> => {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const dataDir = mkdtempSync(path.join(tmpdir(), "pfa-eval-data-"));
  const standalone = path.join(version.dir, ".next/standalone");
  let output = "";
  const server = spawn(process.execPath, ["server.js"], {
    cwd: standalone,
    env: {
      ...cleanEnv(),
      NODE_ENV: "production",
      PORT: String(port),
      HOSTNAME: "127.0.0.1",
      DATA_DIR: dataDir,
      RATES_OFFLINE: "1",
      MIN_FREE_DISK_MB: "0",
      // Every synthetic user gets an address of its own, so that limits per address never bite.
      TRUSTED_IP_HEADER: "x-real-ip",
      EVAL_NOW,
      NODE_OPTIONS: `--import ${path.join(import.meta.dirname, "clock.mjs")}`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout?.on("data", (chunk) => (output = (output + chunk).slice(-20_000)));
  server.stderr?.on("data", (chunk) => {
    output = (output + chunk).slice(-20_000);
    if (process.env.EVAL_SERVER_LOG) process.stderr.write(chunk);
  });
  await waitForHealth(url, server, () => output);
  const kill = () => server.kill();
  process.once("exit", kill);

  let users = 0;
  const createUser: Sandbox["createUser"] = async ({ data, lang = "en", access = "write" } = {}) => {
    users += 1;
    const address = `10.${(users >> 16) & 255}.${(users >> 8) & 255}.${users & 255}`;
    let cookie = "";
    const api: User["api"] = async (route, { method = "GET", json, form } = {}) => {
      const response = await fetch(`${url}${route}`, {
        method,
        headers: {
          origin: url,
          "x-real-ip": address,
          ...(cookie ? { cookie } : {}),
          ...(json !== undefined ? { "content-type": "application/json" } : {}),
        },
        body: form ?? (json !== undefined ? JSON.stringify(json) : undefined),
      }).catch(() => {
        throw new InfraError("app unreachable");
      });
      const session = response.headers.getSetCookie().find((value) => !/=;|Max-Age=0/i.test(value));
      if (session) cookie = session.split(";")[0];
      // JSON, or the text itself for a downloaded CSV.
      const type = response.headers.get("content-type") ?? "";
      const body = await (type.includes("json") ? response.json() : response.text()).catch(() => null);
      if (!response.ok) {
        // A refused request is a mistake of the harness or a change in the app; only an outage is retried.
        const Failure = response.status >= 500 || response.status === 429 ? InfraError : FatalError;
        throw new Failure(`${method} ${route} -> ${response.status} ${JSON.stringify(body)?.slice(0, 200)}`);
      }
      return body;
    };
    await api("/api/auth/sign-up", {
      method: "POST",
      json: { email: `eval-${users}-${randomBytes(4).toString("hex")}@example.test`, password: randomBytes(18).toString("base64url") },
    });
    if (data) await api("/api/account/import", { method: "POST", json: data });
    const { token } = await api("/api/connections", { method: "POST", // Old versions read `write`, newer ones `access`; each ignores the other.
      json: { label: "eval", write: true, access, lang } });
    return { token, api, mcp: mcpClient(`${url}/api/mcp`, token) };
  };

  return {
    version,
    url,
    mcpUrl: `${url}/api/mcp`,
    createUser,
    stop: async () => {
      process.removeListener("exit", kill);
      if (server.exitCode === null) {
        const exited = new Promise((resolve) => server.once("exit", resolve));
        server.kill();
        await exited;
      }
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
};
