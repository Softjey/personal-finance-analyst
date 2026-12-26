/** One month explained: what came in and went out, and what made it differ from a usual month. */
import { round2 } from "@/lib/currencies";
import type { BankTransaction } from "@/types/bank";
import { median, sum } from "./stats";
import { merchantOf } from "./summary";

/** A usual month is the median of up to this many comparable months before the one shown… */
const USUAL_MONTHS = 6;
/** …and of at least this many. */
const MIN_USUAL_MONTHS = 3;
const ABOUT_USUAL = 0.05;
const MOVERS = 3;

export interface MonthMover {
  category: string;
  spent: number;
  /** Median of the category in the usual months. */
  usual: number;
  change: number;
  /** The month's largest payment there; null when nothing was paid. */
  largest: { id: string; date: string; merchant: string; amount: number } | null;
}

export interface MonthExplained {
  month: string;
  income: number;
  expense: number;
  net: number;
  /** Usual monthly spending; null without enough history, or when the month itself is not comparable. */
  usual: number | null;
  difference: number | null;
  aboutUsual: boolean;
  movers: MonthMover[];
  /** What the listed movers leave of the difference, so that the card adds up. */
  rest: number;
}

/**
 * @param rows counted rows of all time (refunds netted, exclusions applied), with the person's filters
 * @param comparable comparable months of all time for the same accounts
 * @param month `yyyy-MM`; the latest comparable month by default
 */
export const explainMonth = (rows: BankTransaction[], comparable: string[], month = comparable.at(-1)): MonthExplained | null => {
  if (!month) return null;
  const of = (key: string) => rows.filter((row) => row.monthKey === key);
  const spentBy = (list: BankTransaction[]): Map<string, number> => {
    const groups = new Map<string, number>();
    for (const row of list) if (row.amount < 0) groups.set(row.category, (groups.get(row.category) ?? 0) - row.amount);
    return groups;
  };

  const own = of(month);
  const income = sum(own.map((row) => Math.max(row.amount, 0)));
  const expense = sum(own.map((row) => Math.max(-row.amount, 0)));
  const result = { month, income: round2(income), expense: round2(expense), net: round2(income - expense) };

  const before = comparable.filter((key) => key < month).slice(-USUAL_MONTHS);
  // A month that is not whole would look cheaper than usual only because it is cut.
  if (!comparable.includes(month) || before.length < MIN_USUAL_MONTHS) {
    return { ...result, usual: null, difference: null, aboutUsual: false, movers: [], rest: 0 };
  }
  const history = before.map((key) => spentBy(of(key)));
  const usual = median(history.map((groups) => sum([...groups.values()])));
  const now = spentBy(own);
  const movers = [...new Set([now, ...history].flatMap((groups) => [...groups.keys()]))]
    .map((category) => {
      const spent = now.get(category) ?? 0;
      const typical = median(history.map((groups) => groups.get(category) ?? 0));
      return { category, spent, typical, change: spent - typical };
    })
    .filter((item) => Math.abs(item.change) >= 1)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
    .slice(0, MOVERS)
    .map(({ category, spent, typical, change }) => {
      const [largest] = own.filter((row) => row.category === category && row.amount < 0).sort((a, b) => a.amount - b.amount);
      return {
        category,
        spent: round2(spent),
        usual: round2(typical),
        change: round2(change),
        largest: largest
          ? { id: largest.id, date: largest.bookingDateISO, merchant: merchantOf(largest), amount: round2(-largest.amount) }
          : null,
      };
    });

  return {
    ...result,
    usual: round2(usual),
    difference: round2(expense - usual),
    aboutUsual: Math.abs(expense - usual) <= usual * ABOUT_USUAL,
    movers,
    rest: round2(movers.reduce((left, mover) => left - mover.change, expense - usual)),
  };
};
