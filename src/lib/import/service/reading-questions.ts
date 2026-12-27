/** The doubts of a draft's files as questions, their answers, and what is remembered of them. */
import { z } from "zod";
import { openUserDb } from "@/lib/db";
import type { AccountGroup } from "./accounts";
import { groupKey } from "./accounts";
import { accountsOf, applyAnswer, findDoubts, payeeOf, type ReadingAnswer, type Remembered } from "./reading";
import type { DraftData, DraftSource, ReadingQuestion } from "./types";

/** One answer serves every file of a layout and account. */
export const layoutOf = (source: DraftSource): string =>
  source.fingerprint ? `${source.fingerprint}#${accountsOf(source.statement)}` : source.fileId;

/**
 * Rows typed in by an agent are judged as the whole statement, not batch by batch: one batch is too short
 * to show anything, and another may show the direction the first one lacks.
 */
export const withRowDoubts = (data: DraftData): DraftData => {
  const whole = new Map<string, DraftSource["statement"]>();
  for (const { uploadId, fileId, statement } of data.sources) {
    if (uploadId) continue;
    const seen = whole.get(fileId) ?? { accounts: [], transactions: [] };
    seen.transactions.push(...statement.transactions);
    whole.set(fileId, seen);
  }
  const doubts = new Map([...whole].map(([fileId, statement]) => [fileId, findDoubts(statement)]));
  return { ...data, sources: data.sources.map((source) => (source.uploadId ? source : { ...source, doubts: doubts.get(source.fileId) })) };
};

/** The draft with every file read the way the answers say. */
export const withAnswers = (data: DraftData): DraftData => ({
  ...data,
  sources: data.sources.map((source) => ({
    ...source,
    statement: applyAnswer(source.statement, source.doubts, data.readings?.[layoutOf(source)]),
  })),
});

/** An answer in the person's words, or nothing when it does not fit the question. */
export const readingAnswer = (kind: ReadingQuestion["kind"], answer: string): ReadingAnswer | undefined => {
  if (kind === "currency") {
    const code = answer.toUpperCase();
    return Intl.supportedValuesOf("currency").includes(code) ? { currency: code } : undefined;
  }
  if (kind === "date_order") return answer === "dmy" || answer === "mdy" ? { dateOrder: answer } : undefined;
  return answer === "spending" || answer === "income" || answer === "as_read" ? { signs: answer } : undefined;
};

export const readingQuestions = (
  draft: DraftData,
  answered: DraftData,
  accounts: readonly AccountGroup[],
  byRef: ReadonlyMap<string, AccountGroup>
): ReadingQuestion[] => {
  const questions = new Map<string, ReadingQuestion>();
  draft.sources.forEach((source, index) => {
    const { doubts } = source;
    if (!doubts) return;
    const layout = layoutOf(source);
    const answer = draft.readings?.[layout];
    const [first] = answered.sources[index].statement.transactions;
    const add = (kind: ReadingQuestion["kind"], rest: Pick<ReadingQuestion, "suggested" | "reason" | "found" | "read">, given?: string) => {
      const id = `${layout}|${kind}`;
      const question =
        questions.get(id) ??
        ({
          id,
          kind,
          files: [],
          ...rest,
          ...(first ? { example: { date: first.date, amount: first.amount, currency: first.currency } } : {}),
          ...(given ? { answer: given } : {}),
        } satisfies ReadingQuestion);
      if (!question.files.includes(source.name)) question.files.push(source.name);
      questions.set(id, question);
    };

    for (const { read, found, before } of doubts.currency ?? []) {
      // An account the app already holds, recognised without the person's help, says its currency.
      const known = answered.sources[index].statement.accounts.some((account) => {
        const group = byRef.get(groupKey(source.id, account.ref));
        const kept = group && (accounts.find((item) => item.id === (group.mergedInto ?? group.id)) ?? group);
        return Boolean(kept?.accountId) && !draft.accounts[kept!.id]?.target;
      });
      if (!known || answer?.currency) add("currency", { suggested: before ?? read, reason: "no_currency_named", found }, answer?.currency);
    }
    if (doubts.dates) add("date_order", { read: doubts.dates.read, suggested: doubts.dates.suggested, reason: doubts.dates.reason }, answer?.dateOrder);
    if (doubts.signs) add("signs", { suggested: doubts.signs.suggested, reason: "no_signs" }, answer?.signs);
  });
  return [...questions.values()];
};

/** An answer as it is kept. */
const answerSchema = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  dateOrder: z.enum(["dmy", "mdy"]).optional(),
  signs: z.enum(["spending", "income", "as_read"]).optional(),
  incomePayees: z.array(z.string()).optional(),
  named: z.array(z.string()).optional(),
  importId: z.string().optional(),
});

/** By `accountsOf`, the latest last. A restored export may hold anything. */
type Kept = [accounts: string, answer: Remembered][];
const keptSchema = z.array(z.tuple([z.string(), answerSchema]));

const parsed = (json: string | null | undefined): Kept => {
  try {
    return keptSchema.safeParse(JSON.parse(json ?? "[]")).data ?? [];
  } catch {
    return [];
  }
};

const keptFor = (userId: string, fingerprint: string): Kept =>
  parsed((openUserDb(userId).prepare("SELECT answers FROM recipes WHERE fingerprint = ?").get(fingerprint) as
    | { answers: string | null }
    | undefined)?.answers);

const keep = (userId: string, fingerprint: string, kept: Kept): void => {
  openUserDb(userId)
    .prepare("UPDATE recipes SET answers = ? WHERE fingerprint = ?")
    .run(kept.length ? JSON.stringify(kept) : null, fingerprint);
};

/** What was said about this layout before: of the same accounts if known, else the latest. */
export const recall = (userId: string, fingerprint: string, statement: DraftSource["statement"]) => {
  const kept = keptFor(userId, fingerprint);
  const same = kept.find(([accounts]) => accounts === accountsOf(statement));
  const found = same ?? kept.at(-1);
  return found && { answer: found[1], sameAccount: Boolean(same) };
};

const MAX_PAYEES = 50;
const MAX_ACCOUNTS = 10;

/** Saved with the layout's parser. Money received among spending is remembered by who sent it. */
export const rememberReading = (
  userId: string,
  data: DraftData,
  source: DraftSource,
  importId: string,
  rows: readonly { sourceId: string; amount: number; counterparty?: string; description: string }[]
): void => {
  const answer = source.fingerprint ? data.readings?.[layoutOf(source)] : undefined;
  if (!answer) return;
  const own = rows.filter((row) => row.sourceId === source.id);
  // Someone who is also paid (a shop that gave one refund) is not a payer.
  const paid = new Set(own.filter((row) => row.amount < 0).map(payeeOf));
  const income =
    answer.signs === "spending"
      ? [...new Set([...(answer.incomePayees ?? []), ...own.filter((row) => row.amount > 0).map(payeeOf)])]
          .filter((payee) => !paid.has(payee) && payee.length <= 200)
          .slice(-MAX_PAYEES)
      : undefined;
  const accounts = accountsOf(source.statement);
  const kept = keptFor(userId, source.fingerprint!);
  const before = kept.find(([key]) => key === accounts)?.[1];
  const value: Remembered = {
    ...before,
    ...answer,
    incomePayees: income,
    ...(answer.currency ? { named: source.doubts?.currency?.flatMap((item) => item.found) ?? before?.named } : {}),
    importId,
  };
  keep(userId, source.fingerprint!, [...kept.filter(([key]) => key !== accounts), [accounts, value] as Kept[number]].slice(-MAX_ACCOUNTS));
};

/** An undone import was often a wrong answer: it is asked about again. */
export const forgetReading = (userId: string, importId: string): void => {
  const rows = openUserDb(userId).prepare("SELECT fingerprint, answers FROM recipes WHERE answers IS NOT NULL").all() as {
    fingerprint: string;
    answers: string;
  }[];
  for (const row of rows) {
    const kept = parsed(row.answers);
    const left = kept.filter(([, answer]) => answer.importId !== importId);
    if (left.length < kept.length) keep(userId, row.fingerprint, left);
  }
};
