/** Runs a parser (AI-written or saved) over one upload and checks what it returned. */
import { openUserDb } from "@/lib/db";
import { getRates } from "@/lib/dataset/rates";
import { sampleForAi, textMasker, type AiSample } from "@/lib/import/extract";
import { validateParsed, type ParsedStatement, type ValidationIssue } from "@/lib/import/postprocess";
import { PICTURE_CODE } from "@/lib/import/vision/read";
import { runSandboxed } from "@/lib/sandbox";
import { loadUpload, saveParsed, siblingCode, type StoredUpload } from "./uploads";

export interface ParseIssue {
  code: string;
  message: string;
  count: number;
  /** Masked example rows. */
  samples: string[];
}

export interface ParseReport {
  ok: boolean;
  /** The sandbox is overloaded: try the same code again later. */
  busy?: boolean;
  errors: ParseIssue[];
  warnings: ParseIssue[];
  transactions: number;
  accounts: { ref: string; number?: string; name?: string; currency: string; rows: number }[];
  /** The first transactions, masked. */
  sample: string[];
  logs?: string[];
}

const TIMEOUT_MS = 10_000;
const SAMPLE_ROWS = 5;

/** The sample of an AI-facing file description (header, layout, first rows), already masked. */
export const uploadSample = (userId: string, uploadId: string): AiSample => sampleForAi(loadUpload(userId, uploadId).file);

type Mask = ReturnType<typeof textMasker>;

const DATE_LIKE = /^\d{1,4}[./-]\d{1,2}[./-]\d{1,4}$/;
const CURRENCY_LIKE = /^[A-Za-z]{3}$/;

/** Only a value that looks like what its field should hold is shown as it is: a parser may mix up columns. */
const shown = (mask: Mask, key: string, value: unknown): string => {
  const text = String(value);
  if (key === "amount" || key === "balanceAfter") return typeof value === "number" && Math.abs(value) < 1e10 ? text : mask(text, "name");
  if (key === "date") return DATE_LIKE.test(text) ? text : mask(text, "name").slice(0, 40);
  if (key === "currency") return CURRENCY_LIKE.test(text) ? text : mask(text, "name").slice(0, 40);
  return mask(text, /counterparty|name/i.test(key) ? "name" : "body");
};

const describe = (mask: Mask, row: unknown): string => {
  if (row === null || typeof row !== "object") return mask(String(row));
  return Object.entries(row as Record<string, unknown>)
    .slice(0, 12)
    .map(([key, value]) => `${key}=${shown(mask, key, value)}`)
    .join(" | ");
};

const issues = (mask: Mask, list: ValidationIssue[]): ParseIssue[] =>
  list.slice(0, 10).map((issue) => ({
    code: issue.code,
    message: mask(issue.message),
    count: issue.count,
    samples: issue.samples.slice(0, 3).map((sample) => `#${sample.index} ${describe(mask, sample.row)}`),
  }));

interface Run {
  report: ParseReport;
  statement?: ParsedStatement;
}

const run = async (userId: string, upload: StoredUpload, code: string): Promise<Run> => {
  const mask = textMasker();
  const empty = { errors: [], warnings: [], transactions: 0, accounts: [], sample: [] };
  const result = await runSandboxed({
    code,
    entry: "parse",
    input: upload.file,
    timeoutMs: TIMEOUT_MS,
    memoryBytes: 256 * 1024 * 1024,
    owner: userId,
  });
  const logs = result.logs.slice(0, 10).map((line) => mask(line));
  if (!result.ok) {
    const busy = result.error.startsWith("The server is busy");
    const error = { code: busy ? "busy" : "run_failed", message: mask(result.error), count: 1, samples: [] };
    return { report: { ...empty, ok: false, ...(busy ? { busy } : {}), errors: [error], logs } };
  }

  const checked = validateParsed(result.value, { fileRowCount: upload.file.rows.length });
  const data = checked.data;
  const warnings = [...checked.warnings];
  if (data) {
    const rates = await getRates();
    const unknown = [...new Set(data.accounts.map((account) => account.currency))].filter((currency) => !rates[currency]);
    if (unknown.length > 0) {
      warnings.push({ code: "unknown_currency", severity: "warning", message: `No exchange rate for ${unknown.join(", ")}.`, count: unknown.length, samples: [] });
    }
  }
  const report: ParseReport = {
    ok: checked.ok,
    errors: issues(mask, checked.errors),
    warnings: issues(mask, warnings),
    transactions: data?.transactions.length ?? 0,
    accounts: (data?.accounts ?? []).slice(0, 20).map((account) => ({
      ref: mask(account.ref),
      ...(account.number ? { number: `**** ${account.number.replace(/\s/g, "").slice(-4)}` } : {}),
      ...(account.name ? { name: mask(account.name, "name") } : {}),
      currency: shown(mask, "currency", account.currency),
      rows: data!.transactions.filter((row) => row.accountRef === account.ref).length,
    })),
    sample: (data?.transactions ?? []).slice(0, SAMPLE_ROWS).map((row) => describe(mask, row)),
    ...(logs.length > 0 ? { logs } : {}),
  };
  return { report, statement: checked.ok ? data : undefined };
};

/** Tries `code` on the upload. A success is remembered for the draft; a failure changes nothing. */
export const runParser = async (userId: string, uploadId: string, code: string): Promise<ParseReport> => {
  const upload = loadUpload(userId, uploadId);
  // Its rows are what the model saw; a parser over them could only lose the warnings about them.
  if (upload.code === PICTURE_CODE) {
    const message = "Already read from a picture, no parser applies: call build_import_draft.";
    const error = { code: "already_read", message, count: 1, samples: [] };
    return { ok: false, errors: [error], warnings: [], transactions: 0, accounts: [], sample: [] };
  }
  const { report, statement } = await run(userId, upload, code);
  if (statement) saveParsed(userId, uploadId, code, statement);
  return report;
};

export type RecipeOutcome = { status: "parsed"; report: ParseReport } | { status: "needs_ai" } | { status: "busy" };

/**
 * Reads a file with no AI: with the saved recipe of its layout, or with the parser just written for
 * another file of that layout. A parser that no longer works is "needs AI".
 */
export const parseWithRecipe = async (userId: string, uploadId: string): Promise<RecipeOutcome> => {
  const upload = loadUpload(userId, uploadId);
  const recipe = openUserDb(userId).prepare("SELECT id, code FROM recipes WHERE fingerprint = ?").get(upload.fingerprint) as
    | { id: string; code: string }
    | undefined;
  const code = siblingCode(userId, upload.fingerprint) ?? recipe?.code;
  if (!code) return { status: "needs_ai" };
  const { report, statement } = await run(userId, upload, code);
  if (report.busy) return { status: "busy" };
  if (!statement) return { status: "needs_ai" };
  saveParsed(userId, uploadId, code, statement);
  if (recipe) openUserDb(userId).prepare("UPDATE recipes SET last_used_at = ? WHERE id = ?").run(Date.now(), recipe.id);
  return { status: "parsed", report };
};
