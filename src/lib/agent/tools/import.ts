/**
 * Import over chat and MCP. These prepare drafts; `finish_import` confirms one (full control, no open
 * question, never the built-in chat, where the person presses the button under the review).
 */
import { loadCatalog } from "@/lib/personal/store";
import { z } from "zod";
import {
  appendInputSchema,
  appendTransactions,
  applyCategories,
  buildDraft,
  draftEditSchema,
  commitDraft,
  discardDraft,
  getDraft,
  getDraftSummary,
  listDrafts,
  listUncategorizedMerchants,
  listUploads,
  runParser,
  saveUploads,
  SERVICE_LIMITS,
  shortNumbers,
  undoImport,
  updateDraft,
  uploadSample,
  type DraftSummary,
} from "@/lib/import/service";
import { assertHistoryRoom, noteImport, recordChange } from "@/lib/history";
import { createUploadLink, UPLOAD_LINK_MINUTES } from "@/lib/import/links";
import { diskLow } from "@/lib/http/guard";
import type { AgentTool, ToolContext } from "../types";
import { withGuidance } from "../guidance";
import { tool as define, ToolError } from "./tool";

const SAMPLES_PER_CALL = 5;
const QUESTION_ROWS = 10;

const review = (draftId?: string) => ({
  review: draftId ? `/chat?draft=${draftId}` : "/chat",
  note: "Nothing is saved until confirmed: by the user in the app, or with finish_import if you have it and the user asks.",
});

/** The counts and questions of a draft, without the lists an agent does not need. */
const compact = (summary: DraftSummary) => ({
  files: summary.files.map(shortNumbers),
  accounts: summary.accounts.map(({ id, name, number, currency, status, question, candidates, suggested, overlap, rows, closingBalance }) => ({
    id,
    name,
    number: number || undefined,
    currency,
    status,
    rows,
    closingBalance,
    ...(question ? { question, candidates, suggested, sharedRows: overlap } : {}),
  })),
  counts: summary.counts,
  questions: summary.questions,
  // Guesses about how a file reads: saving waits for the answer to each.
  ...(summary.reading.length ? { reading: summary.reading.map((item) => ({ ...item, files: item.files.map(shortNumbers) })) } : {}),
  // People paid again and again: what it is for only the user knows.
  people: summary.payees
    .filter((payee) => payee.person)
    .slice(0, QUESTION_ROWS)
    .map(({ key, name, count, sum, currency, suggested }) => ({ merchant: key, name, count, sum, currency, suggested })),
  warnings: summary.warnings,
  canConfirm: summary.canConfirm,
});

const tool = <I>(
  name: string,
  scope: "read" | "write",
  description: string,
  input: z.ZodType<I>,
  run: (ctx: ToolContext, input: I) => Promise<object>,
  listed?: z.ZodType
): AgentTool<unknown> => define({ name, scope, description, input, run, listed });

const id = z.string().max(80);

const uploadInput = z.strictObject({
  files: z
    .array(
      z.strictObject({
        name: z.string().min(1).max(200).describe("With the extension: csv, tsv, txt, xls, xlsx or pdf."),
        text: z.string().max(1_000_000).optional(),
        base64: z.string().max(1_400_000).optional().describe("For xls, xlsx, pdf, or text not in UTF-8."),
      })
    )
    .min(1)
    .max(SERVICE_LIMITS.filesPerRequest)
    .optional(),
  link: z.boolean().optional().describe("Get a one-time upload link instead, for big files."),
});

const rows = z.array(z.looseObject({}));
const appendListed = z.object({
  draftId: z.string().optional(),
  statement: z.string(),
  batch: z.number().int(),
  accounts: rows.describe("{ref, currency, number?, name?, openingBalance?, closingBalance?}"),
  transactions: rows.describe("{accountRef, date, amount, currency, description, …as in run_import_parser}"),
});
const editListed = z.object({
  draftId: z.string(),
  edits: rows.describe(
    'Each one of: {type:"row", id, include?, category?, internal?, pairWith?, amount?, date?, description?} | {type:"merchant", merchant, category, rule?} | {type:"account", id, name?, accountType?, kind?, target?: "new"|"auto"|{accountId}|{draftAccountId}} | {type:"duplicates", include}'
  ),
});

const uploadFiles = define({
  name: "upload_files",
  description:
    "Hand over statement files to import: their content, or ask for a single-use link to `curl` a file to, or for the user to drop files on. Then list_import_files.",
  scope: "write",
  input: uploadInput,
  async run(ctx, { files, link }) {
    if (Boolean(files) === Boolean(link)) throw new ToolError("invalid", "Give either files or link: true.");
    if (diskLow()) throw new ToolError("busy", "The server cannot take files right now.");
    if (link) {
      if (!ctx.baseUrl) throw new ToolError("invalid", "The user can attach files to the chat directly.");
      const token = createUploadLink(ctx.userId);
      return {
        page: `${ctx.baseUrl}/upload/${token}`,
        curl: `curl -F "files=@statement.csv" ${ctx.baseUrl}/api/upload/${token}`,
        note: `Works once, for ${UPLOAD_LINK_MINUTES} minutes. Repeat -F for several files. The page is for a person, the curl command for a terminal.`,
      };
    }
    const inputs = files!.map((file) => {
      if ((file.text === undefined) === (file.base64 === undefined)) {
        throw new ToolError("invalid", `Give text or base64 for ${file.name}.`);
      }
      return { name: file.name, bytes: new Uint8Array(Buffer.from(file.text ?? file.base64!, file.text === undefined ? "base64" : "utf8")) };
    });
    const results = await saveUploads(ctx.userId, inputs);
    return { files: results.map((item) => ({ ...item, name: shortNumbers(item.name) })) };
  },
});

const finishImport = define({
  name: "finish_import",
  description:
    "Confirm a draft (saves it; every question must be answered by the user first), discard a draft, or undo a confirmed import. Only when the user asks.",
  scope: "full",
  destructive: true,
  needsConfirmation: (_, { action }) => action !== "confirm",
  input: z.strictObject({ action: z.enum(["confirm", "discard", "undo"]), id: z.string().max(80), dry_run: z.boolean().optional() }),
  async run(ctx, { action, id: target, dry_run }) {
    const { userId, source } = ctx;
    if (action === "undo") {
      const done = recordChange(userId, { source, action: "undo_import", dryRun: dry_run }, () => undoImport(userId, target));
      return { ok: true, ...(dry_run ? { dry_run: true } : { change_id: done.changeId }), counts: done.counts };
    }
    if (action === "discard") {
      if (!dry_run) discardDraft(userId, target);
      return { ok: true, ...(dry_run ? { dry_run: true } : {}) };
    }
    if (source === "chat") throw new ToolError("confirm_in_app", "The user confirms with the button of the import review.");
    const summary = await getDraftSummary(userId, target);
    const { accounts, duplicates, transfers, reading } = summary.questions;
    if (!summary.canConfirm || accounts.length || duplicates || transfers || reading) {
      return {
        ok: false,
        error: "open_questions",
        hint: "Ask the user, answer with update_import_draft, then confirm.",
        ...compact(summary),
      };
    }
    if (dry_run) return { ok: true, dry_run: true, ...compact(summary) };
    assertHistoryRoom(userId);
    const record = await commitDraft(userId, target, summary.revision);
    const changeId = noteImport(userId, source, target, record.added);
    return { ok: true, change_id: changeId, importId: target, added: record.added, skipped: record.skipped, accounts: record.accounts };
  },
});

export const importTools: AgentTool<unknown>[] = [
  uploadFiles,
  finishImport,
  tool(
    "list_import_files",
    "read",
    "Uploaded statement files waiting to be imported, open drafts, and a sample of each layout that needs a parser. " +
      "Sample values are masked (letters and digits replaced): use them for the layout only. " +
      "Pass uploadId for the sample of one file, also when its saved parser reads it wrong.",
    z.object({ uploadId: id.optional() }),
    async ({ userId }, input) => {
      if (input.uploadId) return { uploadId: input.uploadId, sample: uploadSample(userId, input.uploadId) };
      const layouts = new Map<string, string>();
      const files = listUploads(userId).map((file) => {
        const info = { ...file, name: shortNumbers(file.name) };
        if (file.parsed || file.knownRecipe) return info;
        const sample = uploadSample(userId, file.id);
        const layout = JSON.stringify([file.format, sample.header, sample.layout.columns]);
        const first = layouts.get(layout);
        if (first) return { ...info, sameLayoutAs: first };
        if (layouts.size >= SAMPLES_PER_CALL) return info;
        layouts.set(layout, file.id);
        return { ...info, sample };
      });
      const drafts = listDrafts(userId).map(({ id: draftId, files: names }) => ({ draftId, files: names.map(shortNumbers) }));
      return withGuidance(userId, { files, drafts, ...review() });
    }
  ),
  tool(
    "run_import_parser",
    "write",
    "Run JavaScript defining `parse(file)` over one upload; file = {name, format, rows: string[][], text}. " +
      "Return {accounts: [{ref, currency, number?, name?, openingBalance?, closingBalance?}], transactions: [{accountRef, date: 'YYYY-MM-DD', " +
      "amount (account currency, expenses negative), currency, description, counterparty?, counterpartyAccount?, balanceAfter?, externalId?, " +
      "bankCategory? (such as refund or transfer)}]}. No imports; never copy masked sample values into the code. One parser per layout is enough.",
    z.object({ uploadId: id, code: z.string().min(1).max(100_000) }),
    async ({ userId }, input) => ({ ...(await runParser(userId, input.uploadId, input.code)), ...review() })
  ),
  tool(
    "build_import_draft",
    "write",
    "Make a draft from parsed files (other files of a known or already parsed layout are read automatically). Pass all files of one import together, so transfers between the user's accounts are found. draftId adds to an existing draft.",
    z.object({ uploadIds: z.array(id).min(1).max(30), draftId: id.optional() }),
    async ({ userId }, input) => {
      const summary = await buildDraft(userId, input);
      return { draftId: summary.id, ...compact(summary), ...review(summary.id) };
    }
  ),
  tool(
    "add_import_transactions",
    "write",
    "Add rows you read yourself (when you cannot upload the file), at most 200 per call, to a new or existing draft. " +
      "One `statement` name per statement, batches from 0; resending a batch replaces it.",
    appendInputSchema,
    async ({ userId }, input) => {
      const result = await appendTransactions(userId, input);
      if (!result.ok || !result.summary) return { ok: false, errors: result.errors, ...review(input.draftId) };
      return { ok: true, draftId: result.draftId, ...compact(result.summary), ...review(result.draftId) };
    },
    appendListed
  ),
  tool(
    "list_uncategorized_merchants",
    "read",
    "Unique merchants of a draft that no rule could categorize, with direction and row count. Answer with apply_import_categories.",
    z.object({ draftId: id }),
    async ({ userId }, input) => ({
      ...(await listUncategorizedMerchants(userId, input.draftId)),
      // Own categories are answered by their id; the name says what they are.
      categories: loadCatalog(userId)
        .categories.filter((item) => !item.hidden && !item.removed && item.id !== "Internal Transfer")
        .map((item) => (item.name ? `${item.id} (${item.name})` : item.id)),
      ...review(input.draftId),
    })
  ),
  tool(
    "apply_import_categories",
    "write",
    "Set the category of merchants from list_uncategorized_merchants. Leave out the ones you cannot tell.",
    z.object({ draftId: id, answers: z.array(z.object({ id, category: z.string().min(1).max(64) })).min(1).max(150) }),
    async ({ userId }, input) => {
      const { applied, unknown, summary } = await applyCategories(userId, input.draftId, input.answers);
      return { applied, unknown, uncategorized: summary.counts.uncategorized, ...review(input.draftId) };
    }
  ),
  tool(
    "update_import_draft",
    "write",
    "Answer a draft's questions and change it as the user asks. Ask the user each question (accounts, how a file reads, rows to decide, people), "
      + "offering its suggested answer; never answer for them. A merchant edit with rule: true keeps the category for later.",
    z.object({ draftId: id, edits: z.array(draftEditSchema).min(1).max(100) }),
    async ({ userId }, input) => ({
      draftId: input.draftId,
      ...compact(await updateDraft(userId, input.draftId, input.edits)),
      ...review(input.draftId),
    }),
    editListed
  ),
  tool(
    "get_import_draft",
    "read",
    "Summary and open questions of a draft, monthly totals, and optionally some rows (filter 'attention' shows the ones to decide).",
    z.object({
      draftId: id,
      rows: z.enum(["attention", "all", "duplicates", "internal", "refunds", "excluded", "uncategorized"]).optional(),
      offset: z.number().int().min(0).optional(),
      search: z.string().max(100).optional(),
    }),
    async ({ userId }, input) => {
      const page = await getDraft(userId, input.draftId, {
        filter: input.rows ?? "attention",
        offset: input.offset,
        search: input.search,
        limit: input.rows ? 50 : QUESTION_ROWS,
      });
      return {
        ...compact(page.summary),
        totals: page.summary.totals,
        matching: page.total,
        rows: page.rows.map(({ id: rowId, account, date, amount, merchant, category, include, duplicate, internal, transferCandidates }) => ({
          id: rowId,
          account,
          date,
          amount,
          merchant: merchant.slice(0, 60),
          category,
          include,
          ...(duplicate ? { duplicate, of: page.duplicateOf[rowId] } : {}),
          ...(internal ? { internal } : {}),
          ...(transferCandidates ? { transferCandidates, suggested: transferCandidates[0] ? { pairWith: transferCandidates[0] } : { internal: true } } : {}),
          ...(include === null ? { suggested: { include: false } } : {}),
        })),
        ...review(input.draftId),
      };
    }
  ),
];
