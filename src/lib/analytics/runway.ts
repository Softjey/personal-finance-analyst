/** How long the money lasts, what cuts would change, and where cutting would hurt least. */
import { groupOf } from "@/lib/categories";
import { round2 } from "@/lib/currencies";
import { sum } from "./stats";
import { clip, merchantOf, ofDirection } from "./summary";
import type { View } from "./view";

export interface Cut {
  /** Category, category group or merchant name. */
  target: string;
  percent?: number;
  /** Money per month, in the view's currency. */
  amount?: number;
}

export interface Scenario {
  cuts?: Cut[];
  extraMonthlyIncome?: number;
  extraMonthlyExpense?: number;
  /** How many months the user wants to be covered. */
  months?: number;
}

/**
 * A rough judgement, not data: how much of a category can usually go, and what that costs in comfort.
 * Categories not listed (housing, food at home, health, taxes, people) are treated as essential.
 */
const FLEXIBILITY: Record<string, { effect: "low" | "medium"; share: number }> = {
  "Bank Fees": { effect: "low", share: 0.8 },
  "Subscriptions & Apps": { effect: "low", share: 0.5 },
  "Cloud & Dev": { effect: "low", share: 0.3 },
  "AI Tools": { effect: "low", share: 0.3 },
  Vending: { effect: "low", share: 0.5 },
  "Food Delivery": { effect: "low", share: 0.5 },
  "Fast Food": { effect: "low", share: 0.4 },
  "Online Payments": { effect: "low", share: 0.3 },
  "Coffee & Bakery": { effect: "medium", share: 0.3 },
  Dining: { effect: "medium", share: 0.3 },
  Shopping: { effect: "medium", share: 0.25 },
  "Clothing & Shoes": { effect: "medium", share: 0.25 },
  Electronics: { effect: "medium", share: 0.3 },
  "Home & Household": { effect: "medium", share: 0.2 },
  Entertainment: { effect: "medium", share: 0.25 },
  Travel: { effect: "medium", share: 0.25 },
  Transport: { effect: "medium", share: 0.15 },
};

const monthsOf = (balance: number, burn: number): number | null => (burn > 0 ? round2(Math.max(balance, 0) / burn) : null);

export const runwayReport = (view: View, scenario: Scenario = {}) => {
  // Monthly figures: only the money of the time the averages cover.
  const expenses = ofDirection(view.averaged, "expense");
  const matching = (target: string) => {
    const wanted = target.toLowerCase();
    return expenses.filter((row) => [row.category, groupOf(row.category), merchantOf(row)].some((name) => name.toLowerCase() === wanted));
  };
  const perMonth = (target: string): number => sum(matching(target).map((row) => Math.abs(row.amount))) / view.averageMonths;
  // Like the dashboard: the balance divided by average monthly spending, income not counted.
  const burn = view.avgMonthlyExpense;
  const base = {
    balance: round2(view.balance),
    avgMonthlyExpense: round2(burn),
    avgMonthlyIncome: round2(view.avgMonthlyIncome),
    runwayMonthsWithoutIncome: monthsOf(view.balance, burn),
    runwayMonthsWithCurrentIncome:
      burn > view.avgMonthlyIncome ? monthsOf(view.balance, burn - view.avgMonthlyIncome) : "income covers spending",
  };

  // What earlier cuts left of each payment, so overlapping targets never save the same money twice.
  const left = new Map(expenses.map((row) => [row, Math.abs(row.amount)]));
  const cuts = (scenario.cuts ?? []).map((cut) => {
    const rows = matching(cut.target);
    const current = perMonth(cut.target);
    const available = sum(rows.map((row) => left.get(row)!)) / view.averageMonths;
    const saved = Math.min(cut.amount ?? (available * (cut.percent ?? 100)) / 100, available);
    const keep = available ? 1 - saved / available : 1;
    for (const row of rows) left.set(row, left.get(row)! * keep);
    return {
      target: clip(cut.target),
      currentPerMonth: round2(current),
      savedPerMonth: round2(saved),
      ...(current === 0 ? { note: "No spending under this name in the period." } : {}),
      ...(current - available >= 0.01 ? { note: "Overlaps an earlier cut; only what was left is counted." } : {}),
    };
  });
  const changed = Boolean(cuts.length || scenario.extraMonthlyExpense || scenario.extraMonthlyIncome);
  const newBurn = Math.max(burn - sum(cuts.map((cut) => cut.savedPerMonth)) + (scenario.extraMonthlyExpense ?? 0), 0);
  const newIncome = view.avgMonthlyIncome + (scenario.extraMonthlyIncome ?? 0);
  const after = monthsOf(view.balance, newBurn);

  const savingOptions = Object.entries(FLEXIBILITY)
    .map(([category, { effect, share }]) => {
      const current = perMonth(category);
      const saved = current * share;
      const months = monthsOf(view.balance, burn - saved);
      return {
        category,
        effectOnLife: effect,
        currentPerMonth: round2(current),
        assumedCutShare: share,
        savedPerMonth: round2(saved),
        runwayGainMonths: months === null || base.runwayMonthsWithoutIncome === null ? null : round2(months - base.runwayMonthsWithoutIncome),
      };
    })
    .filter((item) => item.savedPerMonth > 0 && burn > 0 && item.savedPerMonth / burn >= 0.002)
    // Painless ones first, then by money saved.
    .sort((a, b) => (a.effectOnLife === b.effectOnLife ? b.savedPerMonth - a.savedPerMonth : a.effectOnLife === "low" ? -1 : 1))
    .slice(0, 8);

  const horizon = scenario.months;
  return {
    ...base,
    ...(changed
      ? {
          scenario: {
            cuts,
            avgMonthlyExpense: round2(newBurn),
            avgMonthlyIncome: round2(newIncome),
            runwayMonthsWithoutIncome: after,
            gainMonths:
              after === null || base.runwayMonthsWithoutIncome === null ? null : round2(after - base.runwayMonthsWithoutIncome),
          },
        }
      : {}),
    ...(horizon
      ? {
          need: {
            months: horizon,
            expectedSpending: round2(newBurn * horizon),
            expectedIncome: round2(newIncome * horizon),
            balanceNow: base.balance,
            shortfallWithoutIncome: round2(Math.max(newBurn * horizon - view.balance, 0)),
            shortfallWithIncome: round2(Math.max((newBurn - newIncome) * horizon - view.balance, 0)),
          },
        }
      : {}),
    savingOptions,
    assumptions: [
      "Spending stays at the period's monthly average, which already includes irregular purchases.",
      "Saving options rest on a general judgement of which categories are flexible, not on the user's priorities.",
    ],
  };
};
