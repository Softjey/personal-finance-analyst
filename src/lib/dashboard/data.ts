/**
 * The figures of the built-in charts, computed from one `ChartSource`. Pure: the page builds the source
 * from the finance context, the assistant tools from a `View` (`source.ts`), so both show the same
 * numbers. Categories are whatever the rows carry: ids on the page, the person's names in a view.
 */
import { categoryShifts, shiftMonths } from "@/lib/analytics/windows";
import { merchantOf } from "@/lib/analytics/summary";
import { bucketsOf, flowSeries, spanDays, spendSeries, type Bucket, type Flow, type Span, type Step } from "@/lib/analytics/steps";
import type { MonthPoint } from "@/lib/analytics/coverage";
import { rowGroup } from "@/lib/categories";
import { round2 } from "@/lib/currencies";
import { isChosen, type Choice } from "@/lib/filters";
import type { BankTransaction } from "@/types/bank";
import type { BuiltinId } from "./types";

export interface BalancePoint {
  date: string;
  balance: number;
}

export interface ChartSource {
  /** Every amount of the source is in it. */
  currency: string;
  /** The counted rows of the period: refunds netted, own transfers and left-out rows gone. */
  rows: BankTransaction[];
  /** Those of `rows` the monthly figures are made of. */
  averaged: BankTransaction[];
  averageMonths: number;
  months: MonthPoint[];
  comparableMonths: string[];
  /** The time the charts draw: the period, cut to what there are rows for. Null without any. */
  span: Span | null;
  /** Money on the accounts now. */
  balance: number;
  /** The balance at the start and the end of the period. */
  periodBalance: { opening: number; closing: number; change: number };
  balanceHistory: BalancePoint[];
  /** Months of the balance at the average spending; null when there is nothing to say. */
  runwayMonths: number | null;
}

const incomplete = (source: ChartSource): string[] => source.months.filter((month) => !month.complete).map((month) => month.month);

/** A month or quarter the period only clips the last days of would draw as a fall to nothing. */
const STUB_DAYS = 10;

const buckets = (source: ChartSource, step: Step): Bucket[] => {
  if (!source.span) return [];
  const all = bucketsOf(source.span, step, incomplete(source));
  const [first] = all;
  const stub = (step === "month" || step === "quarter") && all.length > 2 && first && spanDays(first) < STUB_DAYS;
  return stub ? all.slice(1) : all;
};

export const monthlyFigures = (source: ChartSource) => {
  let income = 0;
  let expense = 0;
  for (const row of source.averaged) {
    if (row.amount > 0) income += row.amount;
    else expense -= row.amount;
  }
  const totalIncome = source.rows.reduce((sum, row) => (row.amount > 0 ? sum + row.amount : sum), 0);
  const totalExpense = source.rows.reduce((sum, row) => (row.amount < 0 ? sum - row.amount : sum), 0);
  const months = source.averageMonths || 1;
  return {
    months: source.averageMonths,
    income: round2(income / months),
    expense: round2(expense / months),
    net: round2((income - expense) / months),
    /** The sums the monthly figures are made of. */
    totals: { income: round2(income), expense: round2(expense), net: round2(income - expense) },
    /** The share of the income that stayed, over the whole period; null without income. */
    savingsRate: totalIncome > 0 ? (totalIncome - totalExpense) / totalIncome : null,
  };
};

export const flow = (source: ChartSource, step: Step = "month"): (Bucket & Flow)[] => flowSeries(source.rows, buckets(source, step), step);

export const bestIncomeMonth = (source: ChartSource): { month: string; income: number } | null => {
  let best: { month: string; income: number } | null = null;
  for (const { key, income } of flow(source, "month")) {
    if (income > (best?.income ?? 0)) best = { month: key, income: round2(income) };
  }
  return best;
};

export interface StructureNode {
  id: string;
  /** Sum of the period. */
  total: number;
  monthly: number;
  /** Of all spending, or of all income. */
  share: number;
  /** Empty when the group is its only category. Shares are of the group. */
  categories: { id: string; total: number; monthly: number; share: number }[];
}

/** Spending by group and category, biggest first. */
export const structure = (source: ChartSource, base: "expense" | "income" = "expense"): StructureNode[] => {
  const groups = new Map<string, Map<string, number>>();
  const averaged = new Map<string, number>();
  for (const row of source.rows) {
    if (row.amount >= 0) continue;
    const kids = groups.get(rowGroup(row)) ?? new Map<string, number>();
    kids.set(row.category, (kids.get(row.category) ?? 0) - row.amount);
    groups.set(rowGroup(row), kids);
  }
  for (const row of source.averaged) {
    if (row.amount >= 0) continue;
    for (const id of new Set([`g:${rowGroup(row)}`, `c:${row.category}`])) averaged.set(id, (averaged.get(id) ?? 0) - row.amount);
  }
  const whole = source.rows.reduce(
    (sum, row) => (base === "income" ? (row.amount > 0 ? sum + row.amount : sum) : row.amount < 0 ? sum - row.amount : sum),
    0
  );
  const months = source.averageMonths || 1;
  return [...groups]
    .map(([id, kids]) => {
      const total = [...kids.values()].reduce((sum, value) => sum + value, 0);
      return {
        id,
        total: round2(total),
        monthly: round2((averaged.get(`g:${id}`) ?? 0) / months),
        share: whole > 0 ? total / whole : 0,
        categories:
          kids.size === 1 && kids.has(id)
            ? []
            : [...kids]
                .map(([category, value]) => ({
                  id: category,
                  total: round2(value),
                  monthly: round2((averaged.get(`c:${category}`) ?? 0) / months),
                  share: total > 0 ? value / total : 0,
                }))
                .sort((a, b) => b.total - a.total),
      };
    })
    .sort((a, b) => b.total - a.total);
};

/** How many groups the category chart starts with. */
export const DEFAULT_LINES = 5;

/** The starting choice of the category chart: every category of the groups most was spent on. */
export const defaultLineChoice = (rows: BankTransaction[], count = DEFAULT_LINES): Choice => {
  const totals = new Map<string, { total: number; categories: Set<string> }>();
  for (const row of rows) {
    if (row.amount >= 0) continue;
    const entry = totals.get(rowGroup(row)) ?? { total: 0, categories: new Set<string>() };
    entry.total -= row.amount;
    entry.categories.add(row.category);
    totals.set(rowGroup(row), entry);
  }
  const top = [...totals.values()].sort((a, b) => b.total - a.total).slice(0, count);
  return { mode: "only", names: top.flatMap((entry) => [...entry.categories]) };
};

export interface CategoryLine {
  /** The group; its line sums the chosen categories of it. */
  group: string;
  values: number[];
  total: number;
}

export const categoryLines = (source: ChartSource, step: Step, choice: Choice): { buckets: Bucket[]; lines: CategoryLine[] } => {
  const steps = buckets(source, step);
  const chosen = source.rows.filter((row) => isChosen(choice, row.category));
  // Series by group: the rows carry their group, so it stands in for the category.
  const grouped = chosen.map((row) => ({ ...row, category: rowGroup(row) as BankTransaction["category"] }));
  return { buckets: steps, lines: spendSeries(grouped, steps, step).map(({ category, values, total }) => ({ group: category, values, total })) };
};

export const topCategory = (source: ChartSource): StructureNode | null => structure(source)[0] ?? null;

const spending = (rows: BankTransaction[]): BankTransaction[] => rows.filter((row) => row.amount < 0);

export const topMerchants = (source: ChartSource, limit = 5): { merchant: string; total: number; count: number }[] => {
  const merchants = new Map<string, { total: number; count: number }>();
  for (const row of spending(source.rows)) {
    const entry = merchants.get(merchantOf(row)) ?? { total: 0, count: 0 };
    merchants.set(merchantOf(row), { total: entry.total - row.amount, count: entry.count + 1 });
  }
  return [...merchants]
    .map(([merchant, entry]) => ({ merchant, total: round2(entry.total), count: entry.count }))
    .sort((a, b) => b.total - a.total)
    .slice(0, limit);
};

/** The biggest payment of each payee: twelve rents would push everything else off the list. */
export const largestPayments = (source: ChartSource, limit = 5): BankTransaction[] => {
  const seen = new Set<string>();
  return spending(source.rows)
    .sort((a, b) => a.amount - b.amount)
    .filter((row) => !seen.has(merchantOf(row)) && Boolean(seen.add(merchantOf(row))))
    .slice(0, limit);
};

/** Spending by day of the week, Monday first. */
export const weekdays = (source: ChartSource): { day: number; total: number }[] => {
  const totals = [0, 0, 0, 0, 0, 0, 0];
  for (const row of spending(source.rows)) {
    const day = (new Date(Date.parse(row.bookingDateISO)).getUTCDay() + 6) % 7;
    totals[day] = (totals[day] ?? 0) - row.amount;
  }
  return totals.map((total, day) => ({ day, total: round2(total) }));
};

/** Where monthly spending moved, with the months compared; null with too little history. */
export const movers = (source: ChartSource, limit = 5) => {
  const windows = shiftMonths(source.comparableMonths);
  if (!windows) return null;
  const months = [...windows.previous, ...windows.last];
  return {
    ...windows,
    items: categoryShifts(source)
      .slice(0, limit)
      .map((item) => ({
        ...item,
        spark: months.map((month) =>
          round2(source.rows.reduce((sum, row) => (row.amount < 0 && row.monthKey === month && rowGroup(row) === item.category ? sum - row.amount : sum), 0))
        ),
      })),
  };
};

const DATA: Record<BuiltinId, (source: ChartSource) => unknown> = {
  "income-month": (s) => monthlyFigures(s),
  "expense-month": (s) => monthlyFigures(s),
  "net-month": (s) => monthlyFigures(s),
  "savings-rate": (s) => ({ savingsRate: monthlyFigures(s).savingsRate }),
  capital: (s) => ({ balance: s.balance, change: s.periodBalance.change, history: s.balanceHistory }),
  "balance-change": (s) => s.periodBalance,
  runway: (s) => ({ months: s.runwayMonths, balance: s.balance, monthlyExpense: monthlyFigures(s).expense }),
  "best-income": (s) => bestIncomeMonth(s),
  "top-category": (s) => topCategory(s),
  cashflow: (s) => flow(s),
  structure: (s) => structure(s),
  "category-lines": (s) => categoryLines(s, "month", defaultLineChoice(s.rows)),
  "expense-trend": (s) => flow(s).map(({ key, partial, expense }) => ({ month: key, partial, expense: round2(expense) })),
  "income-trend": (s) => flow(s).map(({ key, partial, income }) => ({ month: key, partial, income: round2(income) })),
  "top-merchants": (s) => topMerchants(s),
  weekdays: (s) => weekdays(s),
  "largest-payments": (s) =>
    largestPayments(s).map((row) => ({ date: row.bookingDateISO, merchant: merchantOf(row), category: row.category, amount: -row.amount })),
  movers: (s) => movers(s),
};

/** The data behind a built-in chart, as JSON. */
export const builtinData = (id: BuiltinId, source: ChartSource): unknown => DATA[id](source);
