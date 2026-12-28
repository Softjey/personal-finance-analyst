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
  markDraftClient,
  loadDraft,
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
import { downloadAttachment } from "@/lib/import/attachments";
import { buildCard, runCardAction, type BuiltCard } from "@/lib/import/chat/card";
import { cardAction } from "@/lib/import/chat/actions";
import type { ImportCard } from "@/lib/import/chat/types";
import { diskLow } from "@/lib/http/guard";
import type { AgentTool, ToolContext } from "../types";
import { withGuidance } from "../guidance";
import { tool as define, ToolError } from "./tool";

const SAMPLES_PER_CALL = 5;
const QUESTION_ROWS = 10;

const review = (draftId?: string) => ({
  review: draftId ? `/chat?draft=${draftId}` : "/chat",
  note: draftId
    ? "Nothing is saved until the user confirms. Next: show_import, the card they check and confirm it on."
    : "Nothing is saved until the user confirms.",
});

/** An import that an assistant starts says so in the history; one the app's chat starts was uploaded here. */
const markNew = (ctx: ToolContext, draftId: string, continued: boolean): void => {
  if (ctx.source === "mcp" && !continued) markDraftClient(ctx.userId, draftId, ctx.client ?? "mcp");
};

/** What the person has filtered in the card, so that "these" in the chat has a meaning. */
const selectionOf = (userId: string, draftId: string) => {
  const { selection } = loadDraft(userId, draftId);
  return selection
    ? {
        card_selection: {
          filter: selection.filter,
          rows: selection.ids.length,
          note: 'When the user says "these", change them with update_import_draft {type: "selection", …}.',
        },
      }
    : {};
};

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
  // What a file did not give: unreadable rows are NOT in the draft, so tell the user.
  ...(summary.fileWarnings.length
    ? { file_warnings: summary.fileWarnings.map((warning) => ({ ...warning, file: shortNumbers(warning.file) })) }
    : {}),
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
  readOnly: boolean,
  description: string,
  input: z.ZodType<I>,
  run: (ctx: ToolContext, input: I) => Promise<object>,
  listed?: z.ZodType
): AgentTool<unknown> => define({ name, readOnly, description, input, run, listed });

const id = z.string().max(80);

const uploadInput = z.strictObject({
  files: z
    .array(
      z.strictObject({
        name: z.string().min(1).max(200).describe("With the extension: csv, tsv, txt, xls, xlsx, pdf, jpg, png or webp."),
        text: z.string().max(1_000_000).optional(),
        base64: z.string().max(1_400_000).optional().describe("For xls, xlsx, pdf, small pictures, or text not in UTF-8. Photos rarely fit: use link."),
      })
    )
    .min(1)
    .max(SERVICE_LIMITS.filesPerRequest)
    .optional(),
  link: z.boolean().optional().describe("Get a one-time upload link instead, for big files."),
  // Filled by ChatGPT itself (`openai/fileParams`); the shape is the one it requires.
  attachments: z
    .array(
      z.strictObject({
        download_url: z.string().max(4000),
        file_id: z.string().max(200),
        mime_type: z.string().max(200).optional(),
        file_name: z.string().max(200).optional(),
      })
    )
    .min(1)
    .max(SERVICE_LIMITS.filesPerRequest)
    .optional()
    .describe("Files the user attached to the chat, if the client can hand them over."),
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
    'Each one of: {type:"selection", category?, include?, internal?, rule?} | {type:"rows", ids, category?, include?, internal?, rule?} | {type:"row", id, include?, category?, internal?, pairWith?, amount?, date?, description?} | {type:"merchant", merchant, category, rule?} | {type:"account", id, name?, accountType?, kind?, target?: "new"|"auto"|{accountId}|{draftAccountId}} | {type:"duplicates", include}'
  ),
});

const uploadFiles = define({
  name: "upload_files",
  description:
    "Hand over statement files to import: the attached file itself (attachments), else its content, else ask for a single-use link to `curl` a file to, or for the user to drop files on. Photos, screenshots and scans are read too; most are too big for base64, so use the link, or read one yourself into add_import_transactions. Then list_import_files.",
  input: uploadInput,
  async run(ctx, { files: given, link, attachments }) {
    if ([given, link, attachments].filter(Boolean).length !== 1) {
      throw new ToolError("invalid", "Give exactly one of files, attachments or link: true.");
    }
    if (attachments && ctx.source !== "mcp") throw new ToolError("invalid", "The user can attach files to the chat directly.");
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
    const downloaded = await Promise.all(
      (attachments ?? []).map(async (file, index) => {
        const bytes = await downloadAttachment(file.download_url);
        if (!bytes) throw new ToolError("invalid", "The attached file could not be fetched. Send its content, or ask for link: true.");
        return { name: file.file_name ?? `attachment-${index + 1}`, bytes };
      })
    );
    const inputs = attachments ? downloaded : given!.map((file) => {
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
    "Confirm a draft (saves it; every question must be answered by the user first), discard a draft, or undo a confirmed import. Only when the user asks. " +
    "If the user sees the show_import card, they confirm with its button instead.",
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

/** The card in words, for the assistant and for clients that draw no card. */
const spoken = ({ card, summary, pending }: BuiltCard) => {
  if (card.state === "question") {
    return {
      draftId: card.draftId,
      state: card.state,
      question: {
        title: card.question.title,
        hint: card.question.hint,
        options: card.question.options.map((option) => ({ label: option.label, edits: pending!.edits[option.id] })),
      },
      next: "If the user sees no card, ask them this one question and send the chosen edits with update_import_draft, then call show_import again.",
    };
  }
  if (card.state === "review") {
    return {
      draftId: card.draftId,
      state: card.state,
      accounts: card.accounts,
      period: { from: card.from, to: card.to },
      new: card.counts.added,
      already_there: card.counts.known,
      uncategorized: card.counts.uncategorized,
      changed: card.counts.changed,
      ...(card.warnings.length ? { file_warnings: card.warnings } : {}),
      ...(card.rules.length ? { new_rules: card.rules } : {}),
      totals: summary!.totals,
      next: "Nothing is saved yet. The user confirms on the card. If they see none, tell them these numbers and call finish_import only after they say yes.",
    };
  }
  return { draftId: card.draftId, state: card.state, ...(card.state === "done" ? { added: card.added } : {}) };
};

const showImport: AgentTool<unknown> = {
  ...define({
    name: "show_import",
    description:
      "Show the user the card of an import draft: the next question only they can answer, or what will be added, with the buttons to confirm or cancel. " +
      "Call it after building the draft and categorizing its merchants, and again after every change. Do not repeat in text what the card shows. " +
      "Repeated rows are decided for you: never ask about duplicates.",
    // Not `readOnly`: showing a draft settles its repeats. Stored data is never touched.
    input: z.object({ draftId: id }),
    run: async ({ userId, lang }, input) => spoken(await buildCard(userId, input.draftId, lang)),
  }),
  app: "import",
  view: async (ctx, input, result) => {
    const state = (result as { state: ImportCard["state"] }).state;
    const { draftId } = input as { draftId: string };
    const revision = state === "question" || state === "review" ? (await buildCard(ctx.userId, draftId, ctx.lang)).card : null;
    return { view: "import", draftId, lang: ctx.lang, origin: ctx.baseUrl, ...(revision && "revision" in revision ? { revision: revision.revision } : {}) };
  },
};

const cardTools: AgentTool<unknown>[] = [
  {
    ...define({
      name: "import_view",
      description: "Used by the import card to read itself.",
      input: z.object({ draftId: id }),
      run: async ({ userId, lang }, input) => (await buildCard(userId, input.draftId, lang)).card,
    }),
    appOnly: true,
    view: async (_, __, result) => result as object,
  },
  {
    ...define({
      name: "import_action",
      description: "Used by the buttons of the import card: the user presses them, never call this yourself.",
      destructive: true,
      // One object at the top, as tool lists require; `cardAction` then checks what each action needs.
      input: z.object({
        action: z.enum(["answer", "confirm", "discard", "undo", "selection"]),
        draftId: id,
        questionId: z.string().max(400).optional(),
        optionId: z.string().max(120).optional(),
        revision: z.string().max(80).optional(),
        ids: z.array(z.string().max(80)).max(5000).optional(),
        filter: z.string().max(300).optional(),
      }),
      run: async ({ userId, source, lang }, input) => {
        const action = cardAction.safeParse(input);
        if (!action.success) throw new ToolError("invalid", "This action is missing something.");
        return runCardAction(userId, source, lang, action.data);
      },
    }),
    appOnly: true,
    view: async (_, __, result) => result as object,
  },
];

export const importTools: AgentTool<unknown>[] = [
  { ...uploadFiles, meta: { "openai/fileParams": ["attachments"] } },
  finishImport,
  showImport,
  ...cardTools,
  tool(
    "list_import_files",
    true,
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
    false,
    "Run JavaScript defining `parse(file)` over one upload; file = {name, format, rows: string[][], text}. " +
      "Return {accounts: [{ref, currency, number?, name?, openingBalance?, closingBalance?}], transactions: [{accountRef, date: 'YYYY-MM-DD', " +
      "amount (account currency, expenses negative), currency, description, counterparty?, counterpartyAccount?, balanceAfter?, externalId?, " +
      "bankCategory? (such as refund or transfer)}]}. No imports; never copy masked sample values into the code. One parser per layout is enough.",
    z.object({ uploadId: id, code: z.string().min(1).max(100_000) }),
    async ({ userId }, input) => ({ ...(await runParser(userId, input.uploadId, input.code)), ...review() })
  ),
  tool(
    "build_import_draft",
    false,
    "Make a draft from parsed files (other files of a known or already parsed layout are read automatically). Pass all files of one import together, so transfers between the user's accounts are found. draftId adds to an existing draft.",
    z.object({ uploadIds: z.array(id).min(1).max(30), draftId: id.optional() }),
    async (ctx, input) => {
      const summary = await buildDraft(ctx.userId, input);
      markNew(ctx, summary.id, Boolean(input.draftId));
      return { draftId: summary.id, ...compact(summary), ...review(summary.id) };
    }
  ),
  tool(
    "add_import_transactions",
    false,
    "Add rows you read yourself (when you cannot upload the file), at most 200 per call, to a new or existing draft. " +
      "One `statement` name per statement, batches from 0; resending a batch replaces it.",
    appendInputSchema,
    async (ctx, input) => {
      const result = await appendTransactions(ctx.userId, input);
      if (result.draftId) markNew(ctx, result.draftId, Boolean(input.draftId));
      if (!result.ok || !result.summary) return { ok: false, errors: result.errors, ...review(input.draftId) };
      return { ok: true, draftId: result.draftId, ...compact(result.summary), ...review(result.draftId) };
    },
    appendListed
  ),
  tool(
    "list_uncategorized_merchants",
    true,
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
    false,
    "Set the category of merchants from list_uncategorized_merchants. Leave out the ones you cannot tell.",
    z.object({ draftId: id, answers: z.array(z.object({ id, category: z.string().min(1).max(64) })).min(1).max(150) }),
    async ({ userId }, input) => {
      const { applied, unknown, summary } = await applyCategories(userId, input.draftId, input.answers);
      return { applied, unknown, uncategorized: summary.counts.uncategorized, ...review(input.draftId) };
    }
  ),
  tool(
    "update_import_draft",
    false,
    "Answer a draft's questions and change it as the user asks. Ask the user each question (accounts, how a file reads, rows to decide, people), "
      + "offering its suggested answer; never answer for them. A merchant edit with rule: true keeps the category for later. "
      + 'What the user filtered in the card is {type: "selection", category?, include?, internal?, rule?}. '
      + 'A category meant for all of a shop or person ("all Żabka", "these" filtered to one merchant) takes rule: true, so it becomes a rule: tell the user, the card shows how many it touches, rule: false takes it back. Then show_import again.',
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
    true,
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
        ...selectionOf(userId, input.draftId),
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
