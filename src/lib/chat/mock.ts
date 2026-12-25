/**
 * A scripted model for development and end-to-end checks without a key (AI_PROVIDER=mock, refused in
 * production). It drives the real tools: importing a plain CSV statement and answering one question
 * about spending.
 */
import type { Model } from "@/lib/ai/model";
import { translations, type Lang } from "@/lib/i18n";

type V4 = Extract<Model, { specificationVersion: "v4" }>;
type Options = Parameters<V4["doGenerate"]>[0];
type Content = Awaited<ReturnType<V4["doGenerate"]>>["content"][number];
type StreamPart = Awaited<ReturnType<V4["doStream"]>>["stream"] extends ReadableStream<infer Part> ? Part : never;

/** Reads a CSV with a header naming a date, an amount and a description column, as one account. */
export const MOCK_PARSER = `
function parse(file) {
  const find = (row, words) => row.findIndex((cell) => words.test(String(cell)));
  const header = file.rows.findIndex((row) => find(row, /date|data|дата/i) >= 0 && find(row, /amount|kwota|сума/i) >= 0);
  const names = file.rows[header];
  const date = find(names, /date|data|дата/i), amount = find(names, /amount|kwota|сума/i);
  const description = find(names, /desc|title|opis|details|опис|деталі/i);
  const balance = find(names, /balance|saldo|залишок/i), currency = find(names, /currency|waluta|валюта/i);
  const number = (value) => Number(String(value).replace(/[^0-9,.-]/g, "").replace(",", "."));
  const code = (file.text.match(/\\b(PLN|EUR|USD|UAH|GBP)\\b/) || [])[1] || "EUR";
  const iso = (value) => String(value).replace(/^(\\d{2})[./](\\d{2})[./](\\d{4}).*/, "$3-$2-$1").slice(0, 10);
  const transactions = file.rows.slice(header + 1)
    .filter((row) => /^\\d{4}-\\d{2}-\\d{2}$/.test(iso(row[date] || "")))
    .map((row) => ({
      accountRef: "main",
      date: iso(row[date]),
      amount: number(row[amount]),
      currency: (currency >= 0 && row[currency]) || code,
      description: row[description >= 0 ? description : 1] || "Payment",
      balanceAfter: balance >= 0 && row[balance] !== "" ? number(row[balance]) : undefined,
    }));
  return { accounts: [{ ref: "main", currency: transactions[0] ? transactions[0].currency : code }], transactions };
}`;

interface Result {
  name: string;
  /** Null when the tool failed. */
  value: Record<string, unknown> | null;
}

type Step = { call: string; input: unknown } | { say: string };

const textOf = (message: Options["prompt"][number]): string =>
  typeof message.content === "string" ? message.content : message.content.map((part) => (part.type === "text" ? part.text : "")).join("\n");

const plan = (prompt: Options["prompt"]): Step => {
  const start = prompt.findLastIndex((message) => message.role === "user");
  const system = textOf(prompt[0]);
  const lang: Lang = /Reply in Ukrainian/.test(system) ? "uk" : /Reply in Polish/.test(system) ? "pl" : "en";
  const results: Result[] = prompt.slice(start + 1).flatMap((message) =>
    message.role === "tool"
      ? message.content.flatMap((part) =>
          part.type === "tool-result"
            ? [{ name: part.toolName, value: part.output.type === "json" ? (part.output.value as Record<string, unknown>) : null }]
            : []
        )
      : []
  );
  const last = (name: string) => results.findLast((result) => result.name === name);
  const uploads = /upload ids: ([\w, -]+)/.exec(textOf(prompt[start]))?.[1].split(", ");
  return uploads ? importStep(uploads, results, last, lang) : questionStep(last, lang);
};

const importStep = (uploads: string[], results: Result[], last: (name: string) => Result | undefined, lang: Lang): Step => {
  const listed = last("list_import_files");
  if (!listed) return { call: "list_import_files", input: {} };
  const files = (listed.value?.files ?? []) as { id: string; parsed: boolean; knownRecipe: boolean }[];
  const attached = files.filter((file) => uploads.includes(file.id));
  const unread = attached.filter((file) => !file.parsed && !file.knownRecipe);
  const runs = results.filter((result) => result.name === "run_import_parser");
  if (runs.length < unread.length) return { call: "run_import_parser", input: { uploadId: unread[runs.length].id, code: MOCK_PARSER } };
  const usable = attached.filter((file) => file.parsed || file.knownRecipe || runs[unread.indexOf(file)]?.value?.ok).map((file) => file.id);
  const failed = {
    say: {
      uk: "Не вдалося прочитати ці файли. Спробуй виписку у форматі CSV.",
      en: "I could not read these files. Try a CSV statement.",
      pl: "Nie udało się odczytać tych plików. Spróbuj wyciągu w formacie CSV.",
    }[lang],
  };
  if (usable.length === 0) return failed;
  const draft = last("build_import_draft");
  if (!draft) return { call: "build_import_draft", input: { uploadIds: usable } };
  const draftId = draft.value?.draftId as string | undefined;
  if (!draftId) return failed;
  const merchants = last("list_uncategorized_merchants");
  if (!merchants) return { call: "list_uncategorized_merchants", input: { draftId } };
  const unknown = (merchants.value?.merchants ?? []) as { id: string; sign: "in" | "out" }[];
  if (unknown.length && !last("apply_import_categories")) {
    const answers = unknown.map((merchant) => ({ id: merchant.id, category: merchant.sign === "in" ? "Other Income" : "Shopping" }));
    return { call: "apply_import_categories", input: { draftId, answers } };
  }
  const counts = draft.value?.counts as { rows: number };
  return {
    say: {
      uk: `Виписки прочитано: операцій — ${counts.rows}. Перевір чернетку й підтвердь її: поки що нічого не збережено.`,
      en: `I read your statements: ${counts.rows} transactions. Check the draft and confirm it; nothing is saved yet.`,
      pl: `Wyciągi odczytane, transakcji: ${counts.rows}. Sprawdź wersję roboczą i ją potwierdź: na razie nic nie jest zapisane.`,
    }[lang],
  };
};

const questionStep = (last: (name: string) => Result | undefined, lang: Lang): Step => {
  if (!last("get_overview")) return { call: "get_overview", input: {} };
  if (!last("get_overview")!.value) {
    return {
      say: { uk: "Даних ще немає: додай виписку.", en: "There is no data yet: add a statement first.", pl: "Nie ma jeszcze danych: dodaj wyciąg." }[lang],
    };
  }
  const summary = last("summarize");
  if (!summary) return { call: "summarize", input: { groupBy: "category", limit: 3 } };
  const basis = summary.value?.basis as { currency?: string } | undefined;
  const categories = summary.value?.by_category as { items: { name: string; total: number }[] } | undefined;
  const top = (categories?.items ?? [])
    .map((item) => `${translations[lang][`category.${item.name}`] || item.name}: ${item.total}`)
    .join("; ");
  return {
    say: {
      uk: `Найбільші категорії витрат (${basis?.currency ?? ""}): ${top}.`,
      en: `Your largest spending categories (${basis?.currency ?? ""}): ${top}.`,
      pl: `Największe kategorie wydatków (${basis?.currency ?? ""}): ${top}.`,
    }[lang],
  };
};

const contentOf = (options: Options): Content => {
  const step: Step = options.toolChoice?.type === "none" ? { say: "Done." } : plan(options.prompt);
  if ("say" in step) return { type: "text", text: step.say };
  return {
    type: "tool-call",
    // Unique within a chat: every earlier call is in the prompt.
    toolCallId: `mock-${options.prompt.length}`,
    toolName: step.call,
    input: JSON.stringify(step.input),
  };
};

const finishOf = (options: Options, content: Content) => {
  const input = Math.ceil(JSON.stringify(options.prompt).length / 4);
  const output = Math.ceil(JSON.stringify(content).length / 4);
  return {
    finishReason: { unified: content.type === "text" ? ("stop" as const) : ("tool-calls" as const), raw: undefined },
    usage: {
      inputTokens: { total: input, noCache: input, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: output, text: output, reasoning: 0 },
    },
  };
};

export const mockModel = (): V4 => ({
  specificationVersion: "v4",
  provider: "mock",
  modelId: "mock",
  supportedUrls: {},
  async doGenerate(options) {
    const content = contentOf(options);
    return { content: [content], ...finishOf(options, content), warnings: [] };
  },
  async doStream(options) {
    const content = contentOf(options);
    const parts: StreamPart[] = [{ type: "stream-start", warnings: [] }];
    if (content.type === "text") {
      parts.push({ type: "text-start", id: "t" });
      for (const delta of content.text.match(/\S+\s*/g) ?? []) parts.push({ type: "text-delta", id: "t", delta });
      parts.push({ type: "text-end", id: "t" });
    } else {
      parts.push(content as StreamPart);
    }
    parts.push({ type: "finish", ...finishOf(options, content) });
    return {
      stream: new ReadableStream<StreamPart>({
        start(controller) {
          for (const part of parts) controller.enqueue(part);
          controller.close();
        },
      }),
    };
  },
});
