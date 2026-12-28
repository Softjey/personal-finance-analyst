"use client";

/** The rows this page works on: the money switches of the account menu apply, the dashboard's filters do not. */
import { useMemo } from "react";
import { modelRowsOf, visibleAccounts, visibleRows } from "@/lib/analytics/dashboard";
import { useFinance } from "@/lib/finance-context";

export function useOperationRows() {
  const { allAccounts, allTransactions, includeInvestments, includeDebts, includeDeposits, includePlanned } = useFinance();
  return useMemo(() => {
    const accounts = visibleAccounts(allAccounts, { investments: includeInvestments, debts: includeDebts, deposits: includeDeposits });
    const shown = visibleRows(modelRowsOf(allTransactions, allAccounts, includeInvestments), accounts, allAccounts);
    return { accounts, rows: includePlanned ? shown : shown.filter((row) => !row.isPlanned) };
  }, [allAccounts, allTransactions, includeInvestments, includeDebts, includeDeposits, includePlanned]);
}
