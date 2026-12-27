/** What the chat shows about an import: progress while it is prepared, then the summary to confirm. */
import type { Lang } from "@/lib/i18n";
import type { DraftSummary } from "./service";

export interface ImportCard {
  /** Operations that confirming adds. The number to lead with: a yearly statement mostly repeats. */
  added: number;
  /** Repeats left out. */
  skipped: number;
  uncategorized: number;
  period: DraftSummary["period"];
  /** Without own transfers, one entry per currency. */
  totals: { currency: string; spent: number; income: number }[];
  /** Questions that block saving; the existing question UI answers them. */
  questions: number;
  canSave: boolean;
}

const round = (value: number): number => Math.round(value * 100) / 100;

export const importCard = (summary: DraftSummary): ImportCard => {
  const totals = new Map<string, ImportCard["totals"][number]>();
  for (const row of summary.totals) {
    const total = totals.get(row.currency) ?? { currency: row.currency, spent: 0, income: 0 };
    total.spent = round(total.spent + row.out - row.transfersOut);
    total.income = round(total.income + row.in - row.transfersIn);
    totals.set(row.currency, total);
  }
  const { accounts, duplicates, reading } = summary.questions;
  return {
    added: summary.counts.included,
    skipped: summary.counts.skipped,
    uncategorized: summary.counts.uncategorized,
    period: summary.period,
    totals: [...totals.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
    questions: accounts.length + duplicates + reading,
    canSave: summary.canConfirm && summary.counts.included > 0,
  };
};

export type ImportStage = "reading" | "categorizing" | "checking";

const STAGES: Record<string, ImportStage> = {
  list_import_files: "reading",
  run_import_parser: "reading",
  build_import_draft: "checking",
  add_import_transactions: "reading",
  list_uncategorized_merchants: "categorizing",
  apply_import_categories: "categorizing",
  update_import_draft: "checking",
  get_import_draft: "checking",
};

interface Part {
  type: string;
  state?: string;
  output?: unknown;
}

/** The stage and the number of operations found so far, from the tool calls of the running answer. */
export const importProgress = (parts: readonly Part[]): { stage: ImportStage; found: number | null } | null => {
  let stage: ImportStage | null = null;
  let found: number | null = null;
  for (const part of parts) {
    const next = part.type.startsWith("tool-") ? STAGES[part.type.slice(5)] : undefined;
    if (!next) continue;
    // A built draft is followed by sorting its payees.
    stage = part.type === "tool-build_import_draft" && part.state === "output-available" ? "categorizing" : next;
    const rows = (part.output as { counts?: { rows?: unknown } } | undefined)?.counts?.rows;
    if (typeof rows === "number") found = rows;
  }
  return stage && { stage, found };
};

/** "1–27 December", in the language's own way of writing a range. */
export const periodText = (locale: string, period: { from: string; to: string }): string => {
  const format = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    ...(period.from.slice(0, 4) === period.to.slice(0, 4) ? {} : { year: "numeric" }),
    timeZone: "UTC",
  });
  return format.formatRange(new Date(period.from), new Date(period.to));
};

/** The dictionary key of a counted phrase; languages without "few" and "many" repeat the plural. */
export const countKey = (lang: Lang, key: string, count: number): string => {
  const form = new Intl.PluralRules(lang).select(count);
  return `${key}.${form === "one" || form === "few" ? form : "many"}`;
};
