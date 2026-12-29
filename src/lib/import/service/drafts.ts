/** Creating, reading and editing drafts. Nothing here writes to accounts or transactions. */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { rulePattern } from "@/lib/personal/pattern";
import { loadCatalog } from "@/lib/personal/store";
import { openUserDb, transaction } from "@/lib/db";
import { getRates } from "@/lib/dataset/rates";
import type { PictureWarning } from "@/lib/import/vision/read";
import { textMasker } from "@/lib/import/extract";
import { parsedAccountSchema, parsedTransactionSchema, validateParsed, type IssueCode, type ParsedStatement } from "@/lib/import/postprocess";
import type { TransactionCategory } from "@/types/bank";
import { cleanMerchant } from "@/lib/merchant";
import { normalizeText } from "@/lib/categorize";
import { compute, type Computed, type ComputedRow } from "./compute";
import { parseWithRecipe } from "./parser";
import { unknownPayees } from "./questions";
import { findDoubts, stillHolds } from "./reading";
import { layoutOf, readingAnswer, recall } from "./reading-questions";
import { shortHash } from "./stored";
import { DRAFT_TTL_MS, ImportError, SERVICE_LIMITS, type DraftData, type DraftRow, type DraftSource, type DraftSummary } from "./types";
import { cleanupExpired, loadUpload } from "./uploads";


// Built in or the person's own: checked against their catalog when applied.
const category = z.string().min(1).max(64);
const rowId = z.string().max(80);
const isoDate = z.iso.date();

export const draftEditSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("row"),
    id: rowId,
    include: z.boolean().optional(),
    category: category.optional(),
    internal: z.boolean().optional(),
    pairWith: rowId.optional(),
    amount: z.number().min(-1e12).max(1e12).optional(),
    date: isoDate.optional(),
    description: z.string().max(500).optional(),
  }),
  z.object({ type: z.literal("merchant"), merchant: rowId, category, rule: z.boolean().optional() }),
  z.object({
    type: z.literal("account"),
    id: rowId,
    name: z.string().trim().min(1).max(80).optional(),
    accountType: z.enum(["bank", "cash", "investment", "debt", "deposit"]).optional(),
    kind: z.enum(["Business", "Personal", "Unknown"]).optional(),
    target: z
      // "auto" takes the choice back, so the account is recognised (or asked about) again.
      .union([z.literal("new"), z.literal("auto"), z.object({ accountId: rowId }), z.object({ draftAccountId: rowId })])
      .optional(),
  }),
  z.object({ type: z.literal("duplicates"), include: z.boolean() }),
  // Many rows at once, by id or as filtered in the import card ("make these Shopping").
  z.object({
    type: z.literal("rows"),
    ids: z.array(rowId).min(1).max(5000),
    include: z.boolean().optional(),
    category: category.optional(),
    internal: z.boolean().optional(),
    // Also a rule for each of their merchants: meant for all of a kind, future ones too.
    rule: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("selection"),
    include: z.boolean().optional(),
    category: category.optional(),
    internal: z.boolean().optional(),
    rule: z.boolean().optional(),
  }),
  // `answer`: a currency code, "dmy" or "mdy", or "spending", "income" or "as_read".
  z.object({ type: z.literal("reading"), id: z.string().max(300), answer: z.string().max(10) }),
]);
export const draftEditsSchema = z.array(draftEditSchema).min(1).max(500);
export type DraftEdit = z.infer<typeof draftEditSchema>;

interface DraftRecord {
  id: string;
  status: "draft" | "confirmed" | "undone";
  data: string;
}

export const loadRecord = (userId: string, draftId: string): DraftRecord => {
  const row = openUserDb(userId).prepare("SELECT id, status, data FROM import_drafts WHERE id = ?").get(draftId) as
    | DraftRecord
    | undefined;
  if (!row) throw new ImportError("not_found", { draftId });
  return row;
};

export const loadDraft = (userId: string, draftId: string): DraftData => {
  cleanupExpired(userId);
  const record = loadRecord(userId, draftId);
  if (record.status !== "draft") throw new ImportError("not_a_draft", { draftId });
  return JSON.parse(record.data) as DraftData;
};

/** The text an "always" rule looks for: the payee's name if the rows hold it, else the bank's wording. */
const payeePattern = (merchant: string): string | null => {
  const name = rulePattern(cleanMerchant(merchant));
  return name && normalizeText(merchant).includes(normalizeText(name)) ? name : rulePattern(merchant);
};

const emptyDraft = (): DraftData => ({ sources: [], rows: {}, accounts: {}, merchants: {}, rules: [] });

const uploadIdsOf = (data: DraftData): string[] => data.sources.flatMap((source) => (source.uploadId ? [source.uploadId] : []));

/** Inserts or updates; a new draft first makes room under the limit. */
const saveDraft = (userId: string, draftId: string, data: DraftData): void => {
  const rows = data.sources.reduce((sum, source) => sum + source.statement.transactions.length, 0);
  const accounts = data.sources.reduce((sum, source) => sum + source.statement.accounts.length, 0);
  if (rows > SERVICE_LIMITS.draftRows || accounts > SERVICE_LIMITS.accountsPerDraft) throw new ImportError("too_large");
  const db = openUserDb(userId);
  const json = JSON.stringify(data);
  const uploadIds = JSON.stringify(uploadIdsOf(data));
  const now = Date.now();
  transaction(db, () => {
    const others = db
      .prepare("SELECT COALESCE(SUM(length(data)), 0) AS n FROM import_drafts WHERE status = 'draft' AND id != ?")
      .get(draftId) as { n: number };
    if (others.n + json.length > SERVICE_LIMITS.draftChars) throw new ImportError("too_large");
    const updated = db
      .prepare("UPDATE import_drafts SET data = ?, upload_ids = ?, updated_at = ? WHERE id = ? AND status = 'draft'")
      .run(json, uploadIds, now, draftId).changes;
    if (updated > 0) return;
    const open = db.prepare("SELECT COUNT(*) AS n FROM import_drafts WHERE status = 'draft'").get() as { n: number };
    if (open.n >= SERVICE_LIMITS.openDrafts) throw new ImportError("too_many_drafts");
    db.prepare("INSERT INTO import_drafts (id, status, upload_ids, data, created_at, updated_at) VALUES (?, 'draft', ?, ?, ?, ?)").run(
      draftId,
      uploadIds,
      json,
      now,
      now
    );
  });
};

const cut = (value: string | undefined, length: number): string | undefined => value?.slice(0, length);

/** Bounds what an AI-written parser or an agent can put into a draft. */
const bounded = (statement: ParsedStatement): ParsedStatement => {
  const money = (value: number | undefined) => (value !== undefined && Math.abs(value) < 1e12 ? value : undefined);
  return {
    accounts: statement.accounts.map((account) => ({
      ref: account.ref.slice(0, 100),
      currency: account.currency,
      number: cut(account.number, 64),
      name: cut(account.name, 120),
      openingBalance: money(account.openingBalance),
      closingBalance: money(account.closingBalance),
    })),
    transactions: statement.transactions.map((row) => {
      if (Math.abs(row.amount) >= 1e12) throw new ImportError("invalid");
      return {
        ...row,
        accountRef: row.accountRef.slice(0, 100),
        description: row.description.slice(0, 500),
        counterparty: cut(row.counterparty, 200),
        counterpartyAccount: cut(row.counterpartyAccount, 64),
        externalId: cut(row.externalId, 100),
        bankCategory: cut(row.bankCategory, 100),
        balanceAfter: money(row.balanceAfter),
      };
    }),
  };
};

const warningsOf = (statement: ParsedStatement, fileRowCount: number) =>
  validateParsed(statement, { fileRowCount }).warnings.map(({ code, count }) => ({ code, count }));

/** Replaces a source by id; edits of its rows are kept only when the rows cannot have moved. */
const putSource = (data: DraftData, source: DraftSource): void => {
  const index = data.sources.findIndex((item) => item.id === source.id);
  if (index < 0) {
    data.sources.push(source);
    return;
  }
  if (JSON.stringify(data.sources[index].statement) !== JSON.stringify(source.statement)) {
    for (const id of Object.keys(data.rows)) if (id.startsWith(`${source.id}.`)) delete data.rows[id];
  }
  data.sources[index] = source;
};

/** Removes earlier drafts of the same files, keeping what the user had changed in them. */
const replaceDrafts = (userId: string, uploadIds: readonly string[], sources: readonly DraftSource[]): DraftData => {
  const db = openUserDb(userId);
  const data = emptyDraft();
  data.sources = [...sources];
  const earlier = db
    .prepare(
      `SELECT id, data FROM import_drafts WHERE status = 'draft' AND EXISTS
         (SELECT 1 FROM json_each(upload_ids) WHERE value IN (SELECT value FROM json_each(?))) ORDER BY updated_at`
    )
    .all(JSON.stringify(uploadIds)) as { id: string; data: string }[];
  for (const record of earlier) {
    const old = JSON.parse(record.data) as DraftData;
    // Row edits are kept only for files that were read exactly as before.
    for (const source of old.sources) {
      const now = sources.find((item) => item.id === source.id);
      if (!now || JSON.stringify(now.statement) !== JSON.stringify(source.statement)) continue;
      for (const [rowId, edit] of Object.entries(old.rows)) if (rowId.startsWith(`${source.id}.`)) data.rows[rowId] = edit;
    }
    Object.assign(data.accounts, old.accounts);
    Object.assign(data.merchants, old.merchants);
    data.rules = [...data.rules, ...old.rules];
    data.includePossible = old.includePossible ?? data.includePossible;
    if (old.readings) data.readings = { ...data.readings, ...old.readings };
    if (old.asked) data.asked = [...(data.asked ?? []), ...old.asked];
    db.prepare("DELETE FROM import_drafts WHERE id = ?").run(record.id);
  }
  return data;
};

export interface BuildDraftInput {
  uploadIds: readonly string[];
  /** Add the files to this draft instead of starting a new one. */
  draftId?: string;
}

/**
 * A draft of the given uploads. Files with a saved recipe are read here, with no AI; the others must
 * have passed `runParser` first. An earlier draft of the same files is replaced.
 */
export const buildDraft = async (userId: string, { uploadIds, draftId }: BuildDraftInput): Promise<DraftSummary> => {
  cleanupExpired(userId);
  const ids = [...new Set(uploadIds)];
  if (ids.length === 0 || ids.length > SERVICE_LIMITS.uploads) throw new ImportError("invalid");
  const sources: DraftSource[] = [];
  const remembered: NonNullable<DraftData["readings"]> = {};
  const unparsed: string[] = [];
  for (const uploadId of ids) {
    let upload = loadUpload(userId, uploadId);
    if (!upload.statement) {
      const outcome = await parseWithRecipe(userId, uploadId);
      if (outcome.status === "busy") throw new ImportError("busy");
      if (outcome.status === "parsed") upload = loadUpload(userId, uploadId);
    }
    if (!upload.statement || !upload.code) {
      unparsed.push(uploadId);
      continue;
    }
    const id = `u_${shortHash(uploadId)}`;
    const stored = JSON.parse(upload.statement) as ParsedStatement & { picture?: { warnings: PictureWarning[] } };
    const statement = bounded(stored);
    const before = upload.fingerprint ? recall(userId, upload.fingerprint, statement) : undefined;
    const doubts = findDoubts(statement, upload.file, Date.now(), before?.answer);
    sources.push({
      // A picture's own warnings include what was checked when it was read.
      warnings: stored.picture?.warnings ?? warningsOf(statement, upload.file.rows.length),
      doubts,
      id,
      fileId: id,
      name: upload.file.name,
      uploadId,
      fingerprint: upload.fingerprint,
      code: upload.code,
      statement,
    });
    const holds = before && stillHolds(doubts, before.answer, before.sameAccount);
    if (holds) remembered[layoutOf(sources.at(-1)!)] = holds;
  }
  if (unparsed.length > 0) throw new ImportError("needs_parser", { uploadIds: unparsed });

  const id = draftId ?? randomUUID();
  // One transaction: the drafts it replaces must not be lost when saving the new one fails.
  transaction(openUserDb(userId), () => {
    if (draftId) {
      const data = loadDraft(userId, draftId);
      for (const source of sources) putSource(data, source);
      data.readings = { ...remembered, ...data.readings };
      saveDraft(userId, draftId, data);
      return;
    }
    const data = replaceDrafts(userId, ids, sources);
    data.readings = { ...remembered, ...data.readings };
    saveDraft(userId, id, data);
  });
  return getDraftSummary(userId, id);
};

const agentStatement = z.object({
  accounts: z.array(parsedAccountSchema).min(1).max(20),
  transactions: z.array(parsedTransactionSchema).min(1).max(SERVICE_LIMITS.batchRows),
});

export const appendInputSchema = agentStatement.extend({
  draftId: z.string().max(80).optional(),
  /** Which statement the rows come from; batches of one statement share it. */
  statement: z.string().min(1).max(120),
  /** Number of the batch within the statement; sending the same number again replaces it. */
  batch: z.number().int().min(0).max(10_000),
});

/** These need the whole statement, which a single batch is not. */
const PARTIAL_CODES: ReadonlySet<IssueCode> = new Set(["totals_mismatch", "balance_mismatch", "skipped_rows"]);

export interface AppendResult {
  ok: boolean;
  draftId?: string;
  errors: { code: string; message: string; rows: number[] }[];
  summary?: DraftSummary;
}

/** Adds already structured transactions (from an agent that read the file itself) to a draft. */
export const appendTransactions = async (userId: string, input: z.input<typeof appendInputSchema>): Promise<AppendResult> => {
  cleanupExpired(userId);
  const parsed = appendInputSchema.parse(input);
  const checked = validateParsed(
    { accounts: parsed.accounts, transactions: parsed.transactions },
    { fileRowCount: parsed.transactions.length }
  );
  const errors = checked.errors.filter((issue) => !PARTIAL_CODES.has(issue.code));
  if (errors.length > 0 || !checked.data) {
    return {
      ok: false,
      errors: errors.map((issue) => ({ code: issue.code, message: issue.message, rows: issue.samples.map((sample) => sample.index) })),
    };
  }
  const id = parsed.draftId ?? randomUUID();
  const data = parsed.draftId ? loadDraft(userId, parsed.draftId) : emptyDraft();
  putSource(data, {
    id: `g_${shortHash(`${parsed.statement}|${parsed.batch}`)}`,
    fileId: `g_${shortHash(parsed.statement)}`,
    name: parsed.statement,
    statement: bounded(checked.data),
    // Counted per batch, so warnings that need the whole statement are left out.
    warnings: checked.warnings.filter((issue) => !PARTIAL_CODES.has(issue.code)).map(({ code, count }) => ({ code, count })),
  });
  saveDraft(userId, id, data);
  return { ok: true, draftId: id, errors: [], summary: await getDraftSummary(userId, id) };
};

const isOpenQuestion = (row: ComputedRow): boolean => row.include === null;

const publicRow = (row: ComputedRow): DraftRow => ({
  id: row.id,
  account: row.account,
  date: row.date,
  amount: row.amount,
  currency: row.currency,
  description: row.description,
  counterparty: row.counterparty,
  merchant: row.displayMerchant ?? row.merchant,
  merchantId: row.merchantId,
  category: row.category,
  include: row.include,
  duplicate: row.duplicate,
  internal: row.internal,
  pairId: row.pairId,
  transferCandidates: row.transferCandidates,
  refundOf: row.refundOf,
});

export const summarize = (draftId: string, data: DraftData, computed: Computed): DraftSummary => {
  const { rows, accounts } = computed;
  const totals = new Map<string, DraftSummary["totals"][number]>();
  for (const row of rows) {
    if (row.include !== true) continue;
    const month = row.date.slice(0, 7);
    const key = `${row.account}|${month}`;
    const total =
      totals.get(key) ?? { account: row.account, currency: row.currency, month, in: 0, out: 0, transfersIn: 0, transfersOut: 0, count: 0 };
    const side = row.amount > 0 ? "in" : "out";
    total[side] = Math.round((total[side] + Math.abs(row.amount)) * 100) / 100;
    if (row.internal) {
      const part = row.amount > 0 ? "transfersIn" : "transfersOut";
      total[part] = Math.round((total[part] + Math.abs(row.amount)) * 100) / 100;
    }
    total.count += 1;
    totals.set(key, total);
  }
  const questions = {
    accounts: accounts.filter((account) => account.status === "question").map((account) => account.id),
    duplicates: rows.filter(isOpenQuestion).length,
    transfers: rows.filter((row) => row.transferCandidates).length,
    reading: computed.reading.filter((question) => !question.answer).length,
  };
  const summary = {
    id: draftId,
    files: [...new Set(data.sources.map((source) => source.name))],
    accounts: accounts.map((account) => ({
      id: account.id,
      name: account.name,
      number: account.number,
      currency: account.currency,
      kind: account.kind,
      type: account.type,
      status: account.status,
      accountId: account.accountId,
      candidates: account.candidates,
      question: account.question,
      suggested: account.suggested,
      overlap: account.overlap,
      separated: account.separated,
      openingBalance: account.openingBalance,
      closingBalance: account.closingBalance,
      rows: account.rows,
    })),
    counts: {
      rows: rows.length,
      included: rows.filter((row) => row.include === true).length,
      duplicates: rows.filter((row) => row.duplicate === "exact").length,
      possible: rows.filter((row) => row.duplicate === "possible").length,
      internal: rows.filter((row) => row.internal).length,
      refunds: rows.filter((row) => row.refundOf).length,
      uncategorized: rows.filter((row) => row.uncategorized).length,
      transferQuestions: questions.transfers,
    },
    totals: [...totals.values()].sort((a, b) => a.account.localeCompare(b.account) || a.month.localeCompare(b.month)),
    questions,
    reading: computed.reading,
    payees: unknownPayees(rows, computed.stored, computed.rates),
    warnings: computed.warnings,
    fileWarnings: data.sources.flatMap((source) => (source.warnings ?? []).map((warning) => ({ file: source.name, ...warning }))),
    canConfirm: questions.accounts.length === 0 && questions.duplicates === 0 && questions.reading === 0 && rows.length > 0,
  };
  // The rules are saved by confirming too, so a card that does not show them is out of date.
  return { ...summary, revision: shortHash(JSON.stringify([summary, rows.map(publicRow), data.rules])) };
};

export const computeDraft = async (userId: string, draftId: string): Promise<{ data: DraftData; computed: Computed }> => {
  const rates = await getRates();
  const data = loadDraft(userId, draftId);
  return { data, computed: compute(userId, data, rates) };
};

export const getDraftSummary = async (userId: string, draftId: string): Promise<DraftSummary> => {
  const { data, computed } = await computeDraft(userId, draftId);
  return summarize(draftId, data, computed);
};

export const PAGE_FILTERS = ["all", "attention", "duplicates", "internal", "refunds", "excluded", "uncategorized"] as const;

export interface PageOptions {
  offset?: number;
  limit?: number;
  filter?: (typeof PAGE_FILTERS)[number];
  /** Draft account id. */
  account?: string;
  search?: string;
}

const FILTERS: Record<(typeof PAGE_FILTERS)[number], (row: ComputedRow) => boolean> = {
  all: () => true,
  attention: (row) => row.include === null || Boolean(row.transferCandidates),
  duplicates: (row) => Boolean(row.duplicate),
  internal: (row) => row.internal,
  refunds: (row) => Boolean(row.refundOf),
  excluded: (row) => row.include === false,
  uncategorized: (row) => row.uncategorized,
};

export interface DraftRef {
  date: string;
  amount: number;
  currency: string;
  description: string;
  stored: boolean;
  /** Name of the account it is in. */
  account: string;
}

export interface DraftPage {
  summary: DraftSummary;
  /** Newest first. */
  rows: DraftRow[];
  total: number;
  offset: number;
  /** The rows that the page's rows point to (duplicate of, pair, candidates, refunded purchase). */
  refs: Record<string, DraftRef>;
  duplicateOf: Record<string, string>;
}

export const getDraft = async (userId: string, draftId: string, options: PageOptions = {}): Promise<DraftPage> => {
  const { data, computed } = await computeDraft(userId, draftId);
  const offset = Math.max(0, Math.floor(options.offset ?? 0));
  const limit = Math.min(SERVICE_LIMITS.pageRows, Math.max(1, Math.floor(options.limit ?? 100)));
  const search = options.search?.trim().toLowerCase().slice(0, 100);
  const matching = computed.rows
    .filter(FILTERS[options.filter ?? "all"])
    .filter((row) => !options.account || row.account === options.account)
    .filter((row) => !search || `${row.displayMerchant ?? ""} ${row.merchant} ${row.description}`.toLowerCase().includes(search))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const page = matching.slice(offset, offset + limit);

  const wanted = new Set(
    page.flatMap((row) => [row.duplicateOf, row.pairId, row.refundOf, ...(row.transferCandidates ?? [])]).filter((id) => id !== undefined)
  );
  const refs: Record<string, DraftRef> = {};
  for (const [list, stored] of [[computed.rows, false], [computed.stored.rows, true]] as const) {
    for (const row of list) {
      if (wanted.has(row.id)) {
        const id = "accountId" in row ? row.accountId : row.account;
        const account = (stored ? computed.stored.accounts : computed.accounts).find((item) => item.id === id)?.name ?? "";
        refs[row.id] = { date: row.date, amount: row.amount, currency: row.currency, description: row.description, stored, account };
      }
    }
  }
  return {
    summary: summarize(draftId, data, computed),
    rows: page.map(publicRow),
    total: matching.length,
    offset,
    refs,
    duplicateOf: Object.fromEntries(page.flatMap((row) => (row.duplicateOf ? [[row.id, row.duplicateOf]] : []))),
  };
};

/** Applies the user's (or the assistant's) changes. All of them or, when one refers to nothing, none. */
export const updateDraft = async (userId: string, draftId: string, edits: readonly DraftEdit[]): Promise<DraftSummary> => {
  const parsed = draftEditsSchema.parse(edits);
  const rates = await getRates();
  // Nothing may be awaited from here to the save, or a parallel edit would be lost.
  const data = loadDraft(userId, draftId);
  const computed = compute(userId, data, rates);
  const rows = new Map(computed.rows.map((row) => [row.id, row]));
  const unknown = (id: string) => new ImportError("invalid", { id });

  const catalog = loadCatalog(userId);
  const asked = new Set(data.asked);
  // Edits of many rows are the same edit of each.
  const each = parsed.flatMap((edit): DraftEdit[] => {
    if (edit.type !== "rows" && edit.type !== "selection") return [edit];
    const ids = edit.type === "rows" ? edit.ids : data.selection?.ids;
    if (!ids?.length) throw unknown("selection");
    const { include, category: chosen, internal, rule } = edit;
    const merchants: DraftEdit[] =
      rule !== undefined && chosen
        ? [...new Set(ids.flatMap((id) => rows.get(id)?.merchantId ?? []))].map((merchant) => ({ type: "merchant", merchant, category: chosen, rule }))
        : [];
    return [...merchants, ...ids.map((id): DraftEdit => ({
      type: "row",
      id,
      ...(include === undefined ? {} : { include }),
      ...(chosen === undefined ? {} : { category: chosen }),
      ...(internal === undefined ? {} : { internal }),
    }))];
  });
  for (const edit of each) {
    if (edit.type === "rows" || edit.type === "selection") continue;
    if (edit.type === "row" && (edit.category !== undefined || edit.internal !== undefined)) {
      const merchant = rows.get(edit.id)?.merchantId;
      if (merchant) asked.add(merchant);
    }
    if (edit.type === "merchant") asked.add(edit.merchant);
    if ((edit.type === "row" || edit.type === "merchant") && edit.category) {
      const info = catalog.get(edit.category);
      if (!info || info.removed) throw unknown(edit.category);
    }
    if (edit.type === "reading") {
      const question = computed.reading.find((item) => item.id === edit.id);
      const answer = question && readingAnswer(question.kind, edit.answer);
      if (!answer) throw unknown(edit.id);
      const layout = edit.id.slice(0, edit.id.lastIndexOf("|"));
      data.readings = { ...data.readings, [layout]: { ...data.readings?.[layout], ...answer } };
    } else if (edit.type === "duplicates") {
      data.includePossible = edit.include;
      for (const decided of Object.values(data.rows)) {
        if (decided.decidedOf === undefined) continue;
        delete decided.include;
        delete decided.decidedOf;
      }
    } else if (edit.type === "row") {
      const { id, ...rest } = edit;
      const change: Partial<typeof rest> = rest;
      delete change.type;
      if (!rows.has(id)) throw unknown(id);
      if (change.pairWith) {
        const other = rows.get(change.pairWith) ?? computed.stored.rows.find((row) => row.id === change.pairWith);
        if (!other || Math.sign(other.amount) === Math.sign(change.amount ?? rows.get(id)!.amount)) throw unknown(change.pairWith);
        change.internal = true;
      }
      const next = { ...data.rows[id], ...change };
      if (change.include !== undefined) delete next.decidedOf;
      if (change.internal === false) delete next.pairWith;
      // The later of the two says what the user means.
      if (change.category !== undefined && change.internal === undefined) delete next.internal;
      if (change.internal !== undefined && change.category === undefined) delete next.category;
      data.rows[id] = next;
    } else if (edit.type === "merchant") {
      const own = computed.rows.filter((row) => row.merchantId === edit.merchant);
      if (own.length === 0) throw unknown(edit.merchant);
      data.merchants[edit.merchant] = edit.category;
      for (const row of own) if (data.rows[row.id]) delete data.rows[row.id].category;
      const pattern = edit.rule === undefined ? null : payeePattern(own[0].merchant);
      if (pattern) {
        const others = data.rules.filter((rule) => rule.pattern !== pattern);
        // `rule: false` takes a rule of this import back.
        data.rules = edit.rule ? [...others, { pattern, category: edit.category }] : others;
      }
    } else {
      const account = computed.accounts.find((item) => item.id === edit.id);
      // A merged account is hidden but can still be taken apart again.
      if (!account && !data.accounts[edit.id]) throw unknown(edit.id);
      const target = edit.target;
      if (target && target !== "new" && target !== "auto") {
        const fits =
          "accountId" in target
            ? computed.stored.accounts.some((item) => item.id === target.accountId && item.currency === account?.currency)
            : computed.accounts.some((item) => item.id === target.draftAccountId && item.id !== edit.id && item.currency === account?.currency);
        if (!fits) throw unknown("accountId" in target ? target.accountId : target.draftAccountId);
      }
      data.accounts[edit.id] = {
        ...data.accounts[edit.id],
        ...(edit.name ? { name: edit.name } : {}),
        ...(edit.accountType ? { type: edit.accountType } : {}),
        ...(edit.kind ? { kind: edit.kind } : {}),
        ...(target && target !== "auto" ? { target } : {}),
      };
      if (target === "auto") delete data.accounts[edit.id].target;
    }
  }
  if (asked.size) data.asked = [...asked];
  saveDraft(userId, draftId, data);
  return getDraftSummary(userId, draftId);
};

/** Stores what the import card decided or remembered. Call it without awaiting anything since the data was read. */
export const storeDraft = (userId: string, draftId: string, data: DraftData): void => saveDraft(userId, draftId, data);

/** Says which assistant made a draft, once. */
export const markDraftClient = (userId: string, draftId: string, client: string): void => {
  openUserDb(userId).prepare("UPDATE import_drafts SET client = COALESCE(client, ?) WHERE id = ? AND status = 'draft'").run(client, draftId);
};

export interface DraftListItem {
  id: string;
  files: string[];
  /** The waiting files it was made from; two files can share a name. */
  uploadIds: string[];
  updatedAt: number;
  expiresAt: number;
}

export const listDrafts = (userId: string): DraftListItem[] => {
  cleanupExpired(userId);
  const rows = openUserDb(userId)
    .prepare("SELECT id, data, updated_at AS updatedAt FROM import_drafts WHERE status = 'draft' ORDER BY updated_at DESC")
    .all() as { id: string; data: string; updatedAt: number }[];
  return rows.map((row) => {
    const data = JSON.parse(row.data) as DraftData;
    return {
      id: row.id,
      files: [...new Set(data.sources.map((source) => source.name))],
      uploadIds: uploadIdsOf(data),
      updatedAt: row.updatedAt,
      expiresAt: row.updatedAt + DRAFT_TTL_MS,
    };
  });
};

/** Drops the draft and the raw files it came from. */
export const discardDraft = (userId: string, draftId: string): void => {
  const db = openUserDb(userId);
  transaction(db, () => {
    const data = loadDraft(userId, draftId);
    const remove = db.prepare("DELETE FROM uploads WHERE id = ?");
    for (const uploadId of uploadIdsOf(data)) remove.run(uploadId);
    db.prepare("DELETE FROM import_drafts WHERE id = ?").run(draftId);
  });
};

const TRANSFER_TEXT = /transfer|przelew|переказ|перевод|^(to|from|від|от|od|dla)[\s:]/i;

/** How likely the merchant of this row is a person: a transfer's counterparty more often than not. */
const maskMode = (row: ComputedRow): "name" | "body" | "shop" => {
  if (row.counterpartyAccount || TRANSFER_TEXT.test(row.description.trim())) return "name";
  return row.counterparty ? "body" : "shop";
};

export interface UncategorizedMerchants {
  merchants: { id: string; name: string; sign: "in" | "out"; count: number }[];
  /** More merchants wait for another call. */
  remaining: number;
}

/** Each unknown merchant once, people's names masked, for an AI to categorize. */
export const listUncategorizedMerchants = async (userId: string, draftId: string): Promise<UncategorizedMerchants> => {
  const { computed } = await computeDraft(userId, draftId);
  const merchants = new Map<string, { row: ComputedRow; count: number }>();
  for (const row of computed.rows) {
    if (!row.uncategorized) continue;
    const entry = merchants.get(row.merchantId);
    if (entry) entry.count += 1;
    else merchants.set(row.merchantId, { row, count: 1 });
  }
  const sorted = [...merchants.values()].sort((a, b) => b.count - a.count);
  const mask = textMasker();
  return {
    merchants: sorted.slice(0, SERVICE_LIMITS.merchantsPerCall).map(({ row, count }) => ({
      id: row.merchantId,
      name: mask(row.displayMerchant ?? row.merchant, maskMode(row)),
      sign: row.amount < 0 ? ("out" as const) : ("in" as const),
      count,
    })),
    remaining: Math.max(0, sorted.length - SERVICE_LIMITS.merchantsPerCall),
  };
};

export const applyCategories = async (
  userId: string,
  draftId: string,
  answers: readonly { id: string; category: TransactionCategory }[]
): Promise<{ applied: number; unknown: string[]; summary: DraftSummary }> => {
  const rates = await getRates();
  const data = loadDraft(userId, draftId);
  const known = new Set(compute(userId, data, rates).rows.map((row) => row.merchantId));
  const catalog = loadCatalog(userId);
  const valid = answers.filter(
    (answer) => known.has(answer.id) && answer.category !== "Internal Transfer" && catalog.get(answer.category)?.removed === false
  );
  for (const answer of valid) data.merchants[answer.id] = category.parse(answer.category);
  saveDraft(userId, draftId, data);
  return {
    applied: valid.length,
    unknown: answers.filter((answer) => !valid.includes(answer)).map((answer) => answer.id),
    summary: await getDraftSummary(userId, draftId),
  };
};
