/**
 * Opt-in check of the configured model: imports the synthetic statement fixtures and asks the ready
 * questions through a running server, and prints success, tokens and cost per scenario.
 * IT CALLS YOUR AI PROVIDER AND SPENDS MONEY. Nothing runs without --yes.
 *
 *   npm run dev                                  # with your AI settings and a scratch DATA_DIR
 *   node scripts/eval-ai.mjs --yes --data-dir <the same DATA_DIR> [--url http://localhost:3000] [--only mbank]
 *
 * Use a server nobody else is using: tokens and cost are read from all new ai_usage rows.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { readyPrompts } from "../src/lib/agent/prompts.ts";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixtures = path.join(root, "src/lib/import/extract/fixtures");
const { values } = parseArgs({
  options: {
    yes: { type: "boolean" },
    url: { type: "string", default: "http://localhost:3000" },
    "data-dir": { type: "string", default: process.env.DATA_DIR ?? path.join(root, "data") },
    only: { type: "string" },
  },
});
if (!values.yes) {
  console.error("This calls the configured AI provider and costs money. Run again with --yes.");
  process.exit(1);
}

const origin = new URL(values.url).origin;
// The server creates app.db on first use; this request spends nothing.
const probe = await fetch(`${origin}/api/ai/allowance`).then((response) => response.json());
if (probe.reason === "not_configured") {
  console.error("The server has no AI configured.");
  process.exit(1);
}
const appDb = new DatabaseSync(path.join(values["data-dir"], "app.db"), { readOnly: true });
const lastRow = () => appDb.prepare("SELECT COALESCE(MAX(id), 0) AS id FROM ai_usage").get().id;
const usageSince = (id) =>
  appDb
    .prepare(
      "SELECT COUNT(*) AS calls, COALESCE(SUM(input_tokens), 0) AS input, COALESCE(SUM(cache_read_tokens), 0) AS cached, " +
        "COALESCE(SUM(output_tokens), 0) AS output, COALESCE(SUM(cost_usd), 0) AS usd FROM ai_usage WHERE id > ?"
    )
    .get(id);

/** One browser: keeps the session cookie. */
const visitor = () => {
  let cookie = "";
  return async (route, init = {}) => {
    const response = await fetch(`${origin}${route}`, {
      ...init,
      headers: { ...init.headers, origin, ...(cookie && { cookie }) },
    });
    cookie = response.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    return response;
  };
};

let counter = 0;
const chat = async (call, text, uploads) => {
  const id = `eval-${Date.now()}-${++counter}`;
  const message = { id, role: "user", parts: text ? [{ type: "text", text }] : [], ...(uploads && { metadata: { uploads } }) };
  const response = await call("/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chatId: id, lang: "en", message }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    return { error: body.error ?? String(response.status), tools: [], answer: "" };
  }
  const parts = (await response.text())
    .split("\n")
    .filter((line) => line.startsWith("data: {"))
    .map((line) => JSON.parse(line.slice(6)));
  return {
    error: parts.find((part) => part.type === "error")?.errorText,
    tools: parts.filter((part) => part.type === "tool-input-available").map((part) => part.toolName),
    answer: parts.filter((part) => part.type === "text-delta").map((part) => part.delta).join(""),
  };
};

const results = [];
const scenario = async (name, run) => {
  if (values.only && !name.includes(values.only)) return;
  const before = lastRow();
  const started = Date.now();
  let outcome;
  try {
    outcome = await run();
  } catch (error) {
    outcome = { ok: false, note: error.message };
  }
  const used = usageSince(before);
  results.push({
    scenario: name,
    ok: outcome.ok,
    note: outcome.note,
    calls: used.calls,
    input: used.input,
    cached: used.cached,
    output: used.output,
    usd: Number(used.usd.toFixed(4)),
    seconds: Math.round((Date.now() - started) / 1000),
  });
  console.log(`${outcome.ok ? "ok  " : "FAIL"} ${name}`);
};

for (const file of readdirSync(fixtures).filter((name) => name.endsWith(".csv"))) {
  await scenario(`import ${file}`, async () => {
    const call = visitor();
    const form = new FormData();
    form.append("files", new File([readFileSync(path.join(fixtures, file))], file));
    const uploaded = await (await call("/api/import/uploads", { method: "POST", body: form })).json();
    const upload = uploaded.files?.[0];
    if (!upload?.ok) return { ok: false, note: `upload: ${upload?.error ?? uploaded.error}` };
    const turn = await chat(call, "", [{ id: upload.id, name: upload.name }]);
    const { drafts = [] } = await (await call("/api/import/drafts")).json();
    if (!drafts.length) return { ok: false, note: turn.error ?? "no draft" };
    const page = await (await call(`/api/import/drafts/${drafts[0].id}`)).json();
    const { rows, uncategorized } = page.summary.counts;
    const note = turn.error ?? `${rows} of ${upload.rowCount} file rows, ${uncategorized} uncategorized`;
    return { ok: !turn.error && rows > 0, note };
  });
}

const asker = visitor();
let demoLoaded = false;
for (const prompt of readyPrompts) {
  await scenario(`ask ${prompt.id}`, async () => {
    if (!demoLoaded) demoLoaded = (await asker("/api/demo", { method: "POST" })).ok;
    if (!demoLoaded) return { ok: false, note: "could not load the demo data" };
    const turn = await chat(asker, prompt.en);
    const note = turn.error ?? `${turn.tools.length} tool calls`;
    return { ok: !turn.error && turn.tools.length > 0 && turn.answer.length > 0, note };
  });
}

console.table(results);
const total = results.reduce((sum, row) => sum + row.usd, 0);
console.log(`${results.filter((row) => row.ok).length}/${results.length} succeeded, $${total.toFixed(4)} in total.`);
process.exit(results.every((row) => row.ok) ? 0 : 1);
