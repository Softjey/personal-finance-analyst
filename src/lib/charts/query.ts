/** The data half of a chart definition: the same read-only SQL and filters as the `query` tool. */
import { z } from "zod";
import { basisWithCautions } from "@/lib/analytics/review";
import { loadCatalog } from "@/lib/personal";
import { QUERY_LIMITS, runSql } from "@/lib/agent/query/runner";
import { buildTables, type Snapshot } from "@/lib/agent/query/tables";
import { filters } from "@/lib/agent/tools/analytics";

export const CHART_QUERY_LIMITS = { queries: 5, rows: 1000, outputChars: 200_000 };

export const chartQuerySchema = z.strictObject({
  queries: z.array(z.string().min(1).max(QUERY_LIMITS.sqlChars)).min(1).max(CHART_QUERY_LIMITS.queries),
  period: filters.period,
  from: filters.from,
  to: filters.to,
  currency: filters.currency,
  account: filters.account,
  accountCurrency: filters.accountCurrency,
  accountKind: filters.accountKind,
  withholdTaxes: filters.withholdTaxes,
  includePlanned: filters.includePlanned,
  includeInvestments: filters.includeInvestments,
  includeDebts: filters.includeDebts,
  includeDeposits: filters.includeDeposits,
  includeInternalTransfers: filters.includeInternalTransfers,
  excludeCategories: filters.excludeCategories,
});

export type ChartQuery = z.infer<typeof chartQuerySchema>;

/** The period the page shows; it applies to a chart whose query fixes none of its own. */
export interface DateRange {
  from?: string;
  to?: string;
}

export interface ChartData {
  results: { columns: string[]; rows: Record<string, unknown>[] }[];
  currency: string;
  period: { from: string; to: string };
  warnings: string[];
}

export class ChartError extends Error {
  constructor(
    readonly code: "query" | "code" | "drawing" | "definition",
    message: string
  ) {
    super(message);
  }
}

/** Runs the definition's queries over a throwaway copy of this user's data. */
export const chartData = async (userId: string, definition: unknown, range: DateRange = {}): Promise<ChartData> => {
  const parsed = chartQuerySchema.safeParse(definition);
  if (!parsed.success) throw new ChartError("definition", "query must be {queries: [SQL], ...filters of the query tool}.");
  const { queries, ...own } = parsed.data;
  const view = own.period || own.from || own.to ? own : { ...own, ...range };
  if (view.excludeCategories) {
    const catalog = loadCatalog(userId);
    view.excludeCategories = view.excludeCategories.map((item) => catalog.find(item) ?? item);
  }
  let snapshot: Snapshot | null = null;
  const results = await runSql(userId, async () => (snapshot = await buildTables(userId, view)).tables, queries, {
    maxRows: CHART_QUERY_LIMITS.rows,
    outputChars: CHART_QUERY_LIMITS.outputChars,
  });
  const built = snapshot as Snapshot | null;
  const { period, currency, warnings } = basisWithCautions(built!.view);
  return {
    results: results.map((result, index) => {
      if ("error" in result) throw new ChartError("query", `Query ${index + 1}: ${result.error}`);
      // A half-read result would draw wrong totals, so it is an error rather than a picture.
      if (result.truncated) throw new ChartError("query", `Query ${index + 1} returns too much. Aggregate in SQL. ${result.truncated}`);
      return { columns: result.columns, rows: result.rows.map((row) => Object.fromEntries(result.columns.map((name, at) => [name, row[at]]))) };
    }),
    currency,
    period: { from: period.from ?? "", to: period.to ?? "" },
    warnings: [...(warnings ?? []), ...built!.notes],
  };
};
