/** `run_analysis`: agent-written JavaScript over the user's rows, in the sandbox. */
import { rowGroup } from "@/lib/categories";
import { round2 } from "@/lib/currencies";
import { basisWithCautions } from "@/lib/analytics/review";
import { bankView, type View, type ViewFilters } from "@/lib/analytics/view";
import { clip, merchantOf } from "@/lib/analytics/summary";
import { runSandboxed } from "@/lib/sandbox";

const MAX_RESULT_CHARS = 12_000;

export const runAnalysis = async (userId: string, dashboardView: View, code: string, raw: boolean, filters: ViewFilters) => {
  const view = raw ? bankView(dashboardView, filters.excludeCategories) : dashboardView;
  const rows = raw ? view.rows : view.analyzed;
  const averaged = new Set(dashboardView.averaged.map((row) => row.id));
  const input = {
    currency: view.currency,
    period: view.coverage,
    averageMonths: view.averageMonths,
    transactions: rows.map((row) => ({
      date: row.bookingDateISO,
      month: row.monthKey,
      amount: round2(row.amount),
      category: row.category,
      group: rowGroup(row),
      merchant: merchantOf(row),
      description: row.description,
      account: row.accountAlias,
      internal: row.isInternalTransfer,
      planned: row.isPlanned,
      inMonthlyAverage: averaged.has(row.id),
    })),
    // Balances are in each account's own currency.
    accounts: view.accounts.map((account) => ({
      name: account.accountAlias,
      type: account.type,
      kind: account.kind,
      currency: account.currency,
      balance: account.currentBalance,
    })),
  };
  const outcome = await runSandboxed({ code, entry: "analyze", input, owner: userId });
  const common = { basis: basisWithCautions(view, rows.length), rowSet: raw ? "bank rows as imported" : "dashboard rows", code };
  const logs = outcome.logs.slice(0, 20).map((line) => clip(line, 300));
  if (!outcome.ok) return { ...common, error: outcome.error, line: outcome.line, logs };
  if ((JSON.stringify(outcome.value)?.length ?? 0) > MAX_RESULT_CHARS) {
    return { ...common, error: `The result is over ${MAX_RESULT_CHARS} characters. Aggregate or return only the top items.`, logs };
  }
  return { ...common, result: outcome.value ?? null, logs };
};
