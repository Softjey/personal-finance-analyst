/** Forecast of the coming months from complete past months, with a backtest of its accuracy. */
import { addMonths, parseISO } from "date-fns";
import { round2 } from "@/lib/currencies";
import { isoDay } from "./dashboard";
import { mean, median, sum } from "./stats";

type Method = (history: number[]) => number;

export const METHODS: Record<string, Method> = {
  average_last_3: (history) => mean(history.slice(-3)),
  average_last_6: (history) => mean(history.slice(-6)),
  average_all: (history) => mean(history),
  median_last_6: (history) => median(history.slice(-6)),
};
const DEFAULT_METHOD = "average_last_6";
const MIN_TRAINING = 3;

/** For every past month with enough history before it: predict the next `horizon` months and compare. */
export const backtest = (history: number[], method: Method, horizon: number) => {
  const errors: number[] = [];
  for (let origin = MIN_TRAINING; origin + horizon <= history.length; origin += 1) {
    const actual = sum(history.slice(origin, origin + horizon));
    if (actual > 0) errors.push((method(history.slice(0, origin)) * horizon - actual) / actual);
  }
  if (!errors.length) return null;
  return {
    horizonMonths: horizon,
    tests: errors.length,
    averageError: round2(mean(errors.map(Math.abs))),
    worstError: round2(Math.max(...errors.map(Math.abs))),
    /** Errors are shares (0.1 = 10%). Positive bias: predicted too much. */
    bias: round2(mean(errors)),
  };
};

const forecastSeries = (history: number[], horizon: number) => {
  // The method with the smallest past error, on the asked horizon if the history allows it.
  const testable = backtest(history, METHODS[DEFAULT_METHOD], horizon) ? horizon : 1;
  const tested = Object.entries(METHODS)
    .map(([name, method]) => ({ name, result: backtest(history, method, testable) }))
    .filter((item) => item.result)
    .sort((a, b) => a.result!.averageError - b.result!.averageError);
  const name = tested[0]?.name ?? DEFAULT_METHOD;
  const perMonth = METHODS[name](history);
  const requested = backtest(history, METHODS[name], horizon);
  const error = (requested ?? tested[0]?.result)?.averageError;
  return {
    method: name,
    perMonth: round2(perMonth),
    total: round2(perMonth * horizon),
    ...(error === undefined ? {} : { likelyRange: [round2(perMonth * horizon * Math.max(1 - error, 0)), round2(perMonth * horizon * (1 + error))] }),
    backtest: requested ?? {
      insufficient: `Testing a ${horizon}-month forecast needs at least ${horizon + MIN_TRAINING} complete months; there are ${history.length}.`,
      nextMonthOnly: tested[0]?.result ?? null,
    },
    otherMethods: tested.slice(1).map((item) => ({ method: item.name, averageError: item.result!.averageError })),
  };
};

export const forecast = (months: { month: string; income: number; expense: number; complete: boolean }[], horizon: number) => {
  const history = months.filter((month) => month.complete);
  if (history.length < MIN_TRAINING) {
    return { insufficient: `A forecast needs at least ${MIN_TRAINING} complete months; there are ${history.length}.` };
  }
  const last = history.at(-1)!.month;
  return {
    basedOnMonths: { from: history[0].month, to: last, count: history.length },
    horizon: Array.from({ length: horizon }, (_, index) => isoDay(addMonths(parseISO(`${last}-01`), index + 1)).slice(0, 7)),
    expense: forecastSeries(history.map((month) => month.expense), horizon),
    income: forecastSeries(history.map((month) => month.income), horizon),
    assumption:
      "The future resembles the past months; no known life changes, prices or plans are modelled. The method was chosen for its past accuracy, so the stated error is on the optimistic side.",
  };
};
