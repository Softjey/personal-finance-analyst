/** Building the import card, and doing what its buttons ask. */
import { categoryTree } from "@/lib/category-tree";
import { openUserDb } from "@/lib/db";
import { assertHistoryRoom, noteImport, recordChange } from "@/lib/history";
import { categoryStrings } from "@/lib/i18n/categories";
import { categoryPl } from "@/lib/i18n/pl/categories";
import type { Lang } from "@/lib/i18n/types";
import {
  commitDraft,
  computeDraft,
  discardDraft,
  ImportError,
  shortNumbers,
  storeDraft,
  summarize,
  undoImport,
  updateDraft,
  type DraftData,
  type DraftSummary,
} from "@/lib/import/service";
import type { Computed } from "@/lib/import/service/compute";
import { cleanMerchant } from "@/lib/merchant";
import { previewRule } from "@/lib/personal/preview";
import { draftRuleConditions } from "@/lib/import/service/compute";
import { loadCatalog } from "@/lib/personal/store";
import { decide } from "./decide";
import { nextQuestion, type PendingQuestion } from "./questions";
import type { CardAction, ImportCard } from "./types";

/** Decisions can open new ones (an account settled changes which rows repeat), but not for ever. */
const MAX_PASSES = 4;

const settled = async (userId: string, draftId: string): Promise<{ data: DraftData; computed: Computed }> => {
  let current = await computeDraft(userId, draftId);
  for (let pass = 0; pass < MAX_PASSES && decide(current.data, current.computed); pass += 1) {
    storeDraft(userId, draftId, current.data);
    current = await computeDraft(userId, draftId);
  }
  return current;
};

const record = (userId: string, draftId: string): { status: string; data: string } | undefined =>
  openUserDb(userId).prepare("SELECT status, data FROM import_drafts WHERE id = ?").get(draftId) as
    | { status: string; data: string }
    | undefined;

export interface BuiltCard {
  card: ImportCard;
  /** For the text an assistant without a card gets. */
  summary?: DraftSummary;
  pending?: PendingQuestion;
}

export const buildCard = async (userId: string, draftId: string, lang: Lang): Promise<BuiltCard> => {
  const base = { view: "import" as const, draftId, lang };
  const stored = record(userId, draftId);
  // A discarded draft is gone altogether.
  if (!stored) return { card: { ...base, state: "discarded" } };
  if (stored.status === "undone") return { card: { ...base, state: "undone" } };
  if (stored.status === "confirmed") {
    return { card: { ...base, state: "done", added: (JSON.parse(stored.data) as { added: number }).added } };
  }

  const { data, computed } = await settled(userId, draftId);
  const summary = summarize(draftId, data, computed);
  const revision = summary.revision;
  const pending = nextQuestion(lang, data, computed);
  if (pending) return { card: { ...base, state: "question", revision, question: pending.question }, summary, pending };

  if (!data.baseline) {
    data.baseline = Object.fromEntries(computed.rows.map((row) => [row.id, row.category]));
    storeDraft(userId, draftId, data);
  }
  const baseline = data.baseline;
  const added = computed.rows.filter((row) => row.include === true).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const catalog = loadCatalog(userId);
  const names = lang === "pl" ? categoryPl : categoryStrings[lang];
  const nameOf = (id: string): string => catalog.customName(id) ?? names[`category.${id}`] ?? id;
  const currencies = new Set(added.map((row) => row.currency));
  const own = new Set(added.map((row) => row.account));
  return {
    summary,
    card: {
      ...base,
      state: "review",
      revision,
      files: summary.files.map(shortNumbers),
      accounts: computed.accounts.filter((account) => own.has(account.id)).map((account) => shortNumbers(account.name)),
      currency: currencies.size === 1 ? [...currencies][0] : null,
      from: added.at(-1)?.date ?? "",
      to: added[0]?.date ?? "",
      counts: {
        added: added.length,
        known: computed.rows.filter((row) => row.include === false && row.duplicate).length,
        uncategorized: added.filter((row) => row.uncategorized && !row.internal).length,
        changed: added.filter((row) => baseline[row.id] !== undefined && baseline[row.id] !== row.category).length,
      },
      rows: added.map((row) => ({
        id: row.id,
        date: row.date,
        name: shortNumbers(row.displayMerchant ?? cleanMerchant(row.merchant === "—" ? row.description : row.merchant)),
        category: row.internal ? "Internal Transfer" : row.uncategorized ? null : row.category,
        amount: row.amount,
        currency: row.currency,
      })),
      tree: categoryTree(catalog, nameOf),
      warnings: summary.fileWarnings.map((warning) => ({ ...warning, file: shortNumbers(warning.file) })),
      rules: data.rules.map((rule) => ({
        pattern: shortNumbers(rule.pattern),
        category: nameOf(rule.category),
        past: previewRule(userId, { conditions: draftRuleConditions(rule.pattern), actions: { category: rule.category } }, { limit: 0 }).matched,
      })),
    },
  };
};

export interface Outcome {
  card: ImportCard;
  /** The data changed under the button that was pressed: nothing was done. */
  error?: "changed";
}

/** What a button of the card does. Only a person presses these; the model never gets this. */
export const runCardAction = async (userId: string, source: "chat" | "mcp", lang: Lang, action: CardAction): Promise<Outcome> => {
  const { draftId } = action;
  const status = record(userId, draftId)?.status;
  const current = async (error?: "changed"): Promise<Outcome> => ({ card: (await buildCard(userId, draftId, lang)).card, error });

  if (action.action === "confirm") {
    if (status !== "draft") return current();
    assertHistoryRoom(userId);
    try {
      const done = await commitDraft(userId, draftId, action.revision);
      noteImport(userId, source, draftId, done.added);
    } catch (error) {
      if (error instanceof ImportError && error.code === "changed") return current("changed");
      throw error;
    }
  } else if (action.action === "discard") {
    if (status === "draft") discardDraft(userId, draftId);
  } else if (action.action === "undo") {
    if (status === "confirmed") recordChange(userId, { source, action: "undo_import" }, () => undoImport(userId, draftId));
  } else if (action.action === "selection") {
    if (status !== "draft") return current();
    const { data } = await computeDraft(userId, draftId);
    data.selection = action.ids.length ? { ids: action.ids, filter: action.filter } : undefined;
    storeDraft(userId, draftId, data);
  } else {
    if (status !== "draft") return current();
    const { pending } = await buildCard(userId, draftId, lang);
    if (pending?.question.id !== action.questionId) return current("changed");
    const edits = pending.edits[action.optionId];
    if (edits) await updateDraft(userId, draftId, edits);
    else if (action.optionId !== "skip" || !pending.question.skippable) throw new ImportError("invalid");
    if (pending.merchantId) {
      const { data } = await computeDraft(userId, draftId);
      data.asked = [...new Set([...(data.asked ?? []), pending.merchantId])];
      // Passed over: a move the bank calls one's own stays what it looks like, a payment.
      if (!edits && pending.question.id.startsWith("own:")) {
        const ids = Object.values(pending.edits)[0]!.flatMap((edit) => (edit.type === "rows" ? edit.ids : []));
        for (const id of ids) data.rows[id] = { ...data.rows[id], internal: false };
      }
      storeDraft(userId, draftId, data);
    }
  }
  return current();
};
