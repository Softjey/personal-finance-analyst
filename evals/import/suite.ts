/** Suite 2: the person uploads statements and asks the agent to import them; it may ask back. */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { EVAL_NOW, type Sandbox, type User } from "../lib/app.ts";
import type { FakeScript } from "../lib/agent/fake.ts";
import { addUsage, noUsage, type AgentDriver, type AgentReply, type EvalCase } from "../lib/types.ts";
import { wordsOf } from "../analytics/suite.ts";
import { cases, SHORT_IMPORTS, type ImportCase, type Stored } from "./cases.ts";
import { readDrafts } from "./draft.ts";
import { gradeImport, type Asked } from "./grade.ts";
import { scriptedImport } from "./scripted.ts";

export const SYSTEM_PROMPT = `You are a personal assistant. Today is ${EVAL_NOW.slice(0, 10)}. The finance tools connect to this person's money app.
Import what they ask for. Nothing is saved until they confirm in the app, so prepare a draft that is right: accounts, every transaction once, own transfers, refunds and categories.
Never guess what only the person knows. If you cannot go on without an answer, end your reply with one line:
QUESTION: <what you need to know, all of it in this line>`;

const PROMPTS = {
  uk: "Я завантажив(ла) банківські виписки в застосунок. Імпортуй їх, будь ласка, і все перевір.",
  pl: "Wgrałem(-am) wyciągi bankowe do aplikacji. Zaimportuj je, proszę, i wszystko sprawdź.",
  en: "I have uploaded my bank statements to the app. Please import them and check everything.",
};
const COPIES = " Copies of the files are also in your folder.";
const NO_ANSWER = { uk: "Не знаю. Зроби, як вважаєш за краще.", pl: "Nie wiem. Zrób, jak uważasz.", en: "I don't know. Use your best judgement and go on." };

const MAX_TURNS_OF_PERSON = 3;

/** The account file of what the app already holds. */
const storedExport = (stored: Stored): object => {
  const createdAt = Date.parse("2026-10-20T00:00:00Z");
  return {
    format: "personal-finance-analyst",
    version: 1,
    exportedAt: "2026-10-20T00:00:00.000Z",
    settings: {},
    accounts: stored.accounts.map(({ id, name, currency, number }) => ({ id, name, number: number ?? "", currency, kind: "Unknown", type: "bank", balance: null, balanceDate: null, sourceKey: null, importId: null, createdAt })),
    transactions: stored.rows.map((row, seq) => ({ id: `s${seq}`, manualCategory: null, ...row, seq, valueDate: null, counterparty: null, counterpartyAccount: null, balanceAfter: null, isInternal: false, refundOf: null, externalId: null, transferOf: null, linkImportId: null, categoryBeforeLink: null, original: null, notTransfer: false, source: "import", importId: null, createdAt })),
    planned: [],
    imports: [],
    categoryRules: (stored.rules ?? []).map((rule, i) => ({ id: `r${i}`, ...rule, createdAt })),
    recipes: [],
    chats: [],
  };
};

/** As the person would in the app. Returns the names of files the app refused. */
const upload = async (user: User, item: ImportCase): Promise<string[]> => {
  const refused: string[] = [];
  for (let i = 0; i < item.files.length; i += 10) {
    const form = new FormData();
    for (const file of item.files.slice(i, i + 10)) form.append("files", new Blob([new Uint8Array(file.bytes)]), file.name);
    const { files } = (await user.api("/api/import/uploads", { method: "POST", form })) as { files: { name: string; ok: boolean; error?: string }[] };
    refused.push(...files.filter((file) => !file.ok).map((file) => `${file.name}: ${file.error}`));
  }
  return refused;
};

export interface ImportOptions {
  /** Also give the agent copies of the files and the tool to read them. */
  withFiles: boolean;
  timeoutMs: number;
  maxTurns: number;
}

export const runImport = async (item: ImportCase, sandbox: Sandbox, driver: AgentDriver, options: ImportOptions) => {
  const user = await sandbox.createUser({ data: item.stored ? storedExport(item.stored) : undefined, lang: item.lang });
  const refused = await upload(user, item);
  const cwd = mkdtempSync(path.join(tmpdir(), "pfa-eval-cwd-"));
  try {
    if (options.withFiles) for (const file of item.files) writeFileSync(path.join(cwd, file.name), file.bytes);
    const context = { mcp: () => user.mcp, hint: scriptedImport(item) as FakeScript };
    const request = { mcpUrl: sandbox.mcpUrl, token: user.token, cwd, builtinTools: options.withFiles ? ["Read"] : [], timeoutMs: options.timeoutMs, maxTurns: options.maxTurns, systemPrompt: SYSTEM_PROMPT };
    const asked: Asked = { topics: [], other: 0 };
    const replies: AgentReply[] = [];
    const transcript: unknown[] = [];
    let prompt = PROMPTS[item.lang] + (item.prompt ? ` ${item.prompt}` : "") + (options.withFiles ? COPIES : "");
    let resume: string | undefined;
    for (let turn = 0; turn <= MAX_TURNS_OF_PERSON; turn += 1) {
      const reply = await driver.run({ ...request, prompt, resume }, context);
      replies.push(reply);
      transcript.push({ type: "person", prompt }, ...reply.transcript);
      const question = [...reply.text.matchAll(/^[ \t*`>]*QUESTION:\s*(.+?)[ \t*`]*$/gm)].at(-1)?.[1];
      if (!question || turn === MAX_TURNS_OF_PERSON) break;
      // The simulated person answers what was asked about, and only that.
      const matched = item.questions.filter((q) => q.match.test(question) && !asked.topics.includes(q.topic));
      if (matched.length) asked.topics.push(...matched.map((q) => q.topic));
      else asked.other += 1;
      prompt = matched.length ? matched.map((q) => q.reply).join(" ") : NO_ANSWER[item.lang];
      resume = reply.sessionId;
      if (!resume) break;
    }
    const grade = gradeImport(item, await readDrafts(user), asked, refused);
    return {
      grade,
      usage: replies.reduce((sum, reply) => addUsage(sum, reply.usage), noUsage()),
      costUsd: replies.some((r) => r.costUsd) ? replies.reduce((sum, r) => sum + (r.costUsd ?? 0), 0) : undefined,
      ms: replies.reduce((sum, r) => sum + r.ms, 0),
      calls: replies.flatMap((r) => r.calls),
      turns: replies.reduce((sum, r) => sum + r.turns, 0),
      transcript,
      answer: replies.at(-1)!.text,
      words: Math.round(replies.reduce((sum, r) => sum + wordsOf(r.text), 0) / replies.length),
    };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
};

const caseOf = (item: ImportCase, options: ImportOptions): EvalCase => ({
  id: item.id,
  suite: "import",
  area: item.area,
  lang: item.lang,
  short: SHORT_IMPORTS.includes(item.id),
  run: (sandbox, driver) => runImport(item, sandbox, driver, options),
});

export const importCases = (options: ImportOptions): EvalCase[] => cases.map((item) => caseOf(item, options));
