/** The doubts of a draft's files as questions, their answers, and what is remembered of them. */
import { z } from "zod";
import { openUserDb } from "@/lib/db";
import type { AccountGroup } from "./accounts";
import { groupKey } from "./accounts";
import { applyAnswer, payeeOf, type ReadingAnswer } from "./reading";
import type { DraftData, DraftSource, ReadingQuestion } from "./types";

/** One answer serves every file of a layout. */
export const layoutOf = (source: DraftSource): string => source.fingerprint ?? source.fileId;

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
    const add = (kind: ReadingQuestion["kind"], rest: Pick<ReadingQuestion, "suggested" | "reason" | "found">, given?: string) => {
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

    for (const { read, found } of doubts.currency ?? []) {
      // An account the app already holds, recognised without the person's help, says its currency.
      const known = answered.sources[index].statement.accounts.some((account) => {
        const group = byRef.get(groupKey(source.id, account.ref));
        const kept = group && (accounts.find((item) => item.id === (group.mergedInto ?? group.id)) ?? group);
        return Boolean(kept?.accountId) && !draft.accounts[kept!.id]?.target;
      });
      if (!known || answer?.currency) add("currency", { suggested: read, reason: "no_currency_named", found }, answer?.currency);
    }
    if (doubts.dates) add("date_order", { suggested: doubts.dates.suggested, reason: doubts.dates.reason }, answer?.dateOrder);
    if (doubts.signs) add("signs", { suggested: doubts.signs.suggested, reason: "no_signs" }, answer?.signs);
  });
  return [...questions.values()];
};

/** A restored export may hold anything. */
const answerSchema = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  dateOrder: z.enum(["dmy", "mdy"]).optional(),
  signs: z.enum(["spending", "income", "as_read"]).optional(),
  incomePayees: z.array(z.string()).optional(),
});

const parsedAnswer = (json: string): ReadingAnswer | undefined => {
  try {
    return answerSchema.safeParse(JSON.parse(json)).data;
  } catch {
    return undefined;
  }
};

/** What was said about these layouts before. */
export const rememberedAnswers = (userId: string, data: DraftData): void => {
  const find = openUserDb(userId).prepare("SELECT answers FROM recipes WHERE fingerprint = ?");
  for (const source of data.sources) {
    if (!source.doubts || !source.fingerprint || data.readings?.[source.fingerprint]) continue;
    const row = find.get(source.fingerprint) as { answers: string | null } | undefined;
    const answer = row?.answers ? parsedAnswer(row.answers) : undefined;
    if (answer) data.readings = { ...data.readings, [source.fingerprint]: answer };
  }
};

/** Saved with the layout's parser. Money received among spending is remembered by who sent it. */
export const rememberReading = (
  userId: string,
  data: DraftData,
  source: DraftSource,
  rows: readonly { sourceId: string; amount: number; counterparty?: string; description: string }[]
): void => {
  const answer = source.fingerprint ? data.readings?.[source.fingerprint] : undefined;
  if (!answer) return;
  const income =
    answer.signs === "spending"
      ? [...new Set([...(answer.incomePayees ?? []), ...rows.filter((row) => row.sourceId === source.id && row.amount > 0).map(payeeOf)])]
      : undefined;
  openUserDb(userId)
    .prepare("UPDATE recipes SET answers = ? WHERE fingerprint = ?")
    .run(JSON.stringify({ ...answer, ...(income?.length ? { incomePayees: income.slice(0, 50) } : {}) }), source.fingerprint!);
};
