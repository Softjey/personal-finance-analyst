"use client";

/**
 * The figures of the page: every account and row, the period of the page and the switches of the
 * account menu. Computed by the same code as the assistant tools (`lib/analytics/view`).
 */
import { useMemo } from "react";
import { buildView } from "@/lib/analytics/view";
import { rateBetween } from "@/lib/currencies";
import type { ChartSource } from "@/lib/dashboard/data";
import { sourceOfView } from "@/lib/dashboard/source";
import { useFinance } from "@/lib/finance-context";
import { periodRange, type PeriodValue } from "@/lib/period";

export function useChartSource({ period, from, to }: PeriodValue): ChartSource {
  const f = useFinance();
  const rates = f.ratesToBase;
  return useMemo(() => {
    // Rows keep their category ids (the page names and colours them itself), so no catalog is passed.
    const dataset = {
      accounts: f.allAccounts,
      transactions: f.allTransactions,
      ratesToPivot: Object.fromEntries([...f.allAccounts.map((account) => account.currency), f.baseCurrency].map((currency) => [currency, f.rateToBase(currency)])),
      displayCurrency: f.baseCurrency,
      isDemo: f.isDemo,
      hasBusiness: f.hasBusiness,
    };
    const view = buildView(dataset, {
      period,
      ...(period === "custom" && { from: from || undefined, to: to || undefined }),
      includeInvestments: f.includeInvestments,
      includeDebts: f.includeDebts,
      includeDeposits: f.includeDeposits,
      includePlanned: f.includePlanned,
      includeInternalTransfers: !f.excludeInternalTransfers,
      withholdTaxes: f.deductTaxes,
    });
    const source = sourceOfView(dataset, view);
    // The fixed payment due every month even without income counts towards the runway.
    const burn = view.avgMonthlyExpense + (f.deductTaxes ? f.mandatoryMonthly * rateBetween(f.baseCurrency, view.currency, dataset.ratesToPivot) : 0);
    return { ...source, runwayMonths: burn > 0 ? Math.max(source.balance, 0) / burn : null };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `rates` stands for `rateToBase`, which is made anew.
  }, [f.allAccounts, f.allTransactions, f.baseCurrency, rates, f.isDemo, f.hasBusiness, period, from, to, f.includeInvestments, f.includeDebts, f.includeDeposits, f.includePlanned, f.excludeInternalTransfers, f.deductTaxes, f.mandatoryMonthly]);
}

export const rangeOf = (period: PeriodValue): { from?: string; to?: string } => {
  const { start, end } = periodRange(period);
  return { ...(start && { from: start }), ...(end && { to: end }) };
};
