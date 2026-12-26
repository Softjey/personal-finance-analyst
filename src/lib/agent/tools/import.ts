/** Import over chat and MCP. These only prepare drafts: confirming exists in the app alone. */
import { loadCatalog } from "@/lib/personal/store";
import { z } from "zod";
import {
  appendInputSchema,
  appendTransactions,
  applyCategories,
  buildDraft,
  draftEditSchema,
  getDraft,
  ImportError,
  listDrafts,
  listUncategorizedMerchants,
  listUploads,
  runParser,
  shortNumbers,
  updateDraft,
  uploadSample,
  type DraftSummary,
} from "@/lib/import/service";
import type { AgentTool, ToolContext } from "../types";

const SAMPLES_PER_CALL = 5;
const QUESTION_ROWS = 10;

const review = (draftId?: string) => ({
  review: draftId ? `/chat?draft=${draftId}` : "/chat",
  note: "Nothing is saved until the user confirms in the app. You cannot confirm.",
});

/** The counts and questions of a draft, without the lists an agent does not need. */
const compact = (summary: DraftSummary) => ({
  files: summary.files.map(shortNumbers),
  accounts: summary.accounts.map(({ id, name, number, currency, status, question, candidates, rows, closingBalance }) => ({
    id,
    name,
    number: number || undefined,
    currency,
    status,
    rows,
    closingBalance,
    ...(question ? { question, candidates } : {}),
  })),
  counts: summary.counts,
  questions: summary.questions,
  warnings: summary.warnings,
  canConfirm: summary.canConfirm,
});

const failure = (error: unknown) => {
  if (error instanceof ImportError) return { ok: false, error: error.code, ...error.details };
  throw error;
};

const tool = <I>(
  name: string,
  scope: "read" | "write",
  description: string,
  input: z.ZodType<I>,
  run: (ctx: ToolContext, input: I) => Promise<object>
): AgentTool<unknown> => ({
  name,
  scope,
  description,
  input: input as z.ZodType<unknown>,
  execute: async (ctx, value) => {
    try {
      return await run(ctx, value as I);
    } catch (error) {
      return failure(error);
    }
  },
});

const id = z.string().max(80);

export const importTools: AgentTool<unknown>[] = [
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
      return { files, drafts, ...review() };
    }
  ),
  tool(
    "run_import_parser",
    "write",
    "Run JavaScript that defines `parse(file)` over one uploaded file. `file` is {name, format, rows: string[][], text}. " +
      "Return {accounts: [{ref, number?, name?, currency, openingBalance?, closingBalance?}], transactions: [{accountRef, date: 'YYYY-MM-DD', " +
      "amount (signed, account currency, expenses negative), currency, description, counterparty?, counterpartyAccount?, balanceAfter?, " +
      "externalId?, bankCategory? (the bank's own type such as refund or transfer)}]}. Omit what the file does not have. " +
      "Plain JavaScript, no imports; never copy masked sample values into the code. Fix the reported errors and run again. " +
      "One parser per layout is enough: build_import_draft reads the other files of that layout with it.",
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
    "Add transactions you read yourself (when you cannot upload the file), at most 200 per call, to a new or existing draft. " +
      "Amounts are signed (expenses negative), dates YYYY-MM-DD. Keep `statement` the same for one statement and number its batches from 0; " +
      "resending a batch replaces it.",
    appendInputSchema,
    async ({ userId }, input) => {
      const result = await appendTransactions(userId, input);
      if (!result.ok || !result.summary) return { ok: false, errors: result.errors, ...review(input.draftId) };
      return { ok: true, draftId: result.draftId, ...compact(result.summary), ...review(result.draftId) };
    }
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
    "Change a draft as the user asks: include or exclude rows, categories (one row, or a merchant with rule: true), internal transfers, " +
      "account name, accountType, kind or merge target, amount, date and description fixes, or all possible duplicates at once.",
    z.object({ draftId: id, edits: z.array(draftEditSchema).min(1).max(100) }),
    async ({ userId }, input) => ({
      draftId: input.draftId,
      ...compact(await updateDraft(userId, input.draftId, input.edits)),
      ...review(input.draftId),
    })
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
          ...(transferCandidates ? { transferCandidates } : {}),
        })),
        ...review(input.draftId),
      };
    }
  ),
];
