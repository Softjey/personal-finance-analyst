/** Means with bootstrap confidence intervals, and a paired comparison of two versions by case. */
import { rng } from "./rng.ts";

export const mean = (values: number[]): number => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);

export interface Interval {
  mean: number;
  low: number;
  high: number;
  n: number;
}

const SAMPLES = 10_000;

/** 95% interval over cases (repetitions are averaged within a case first). Deterministic. */
export const bootstrap = (values: number[]): Interval => {
  if (values.length === 0) return { mean: 0, low: 0, high: 0, n: 0 };
  const random = rng("bootstrap");
  const means = Array.from({ length: SAMPLES }, () => {
    let sum = 0;
    for (let i = 0; i < values.length; i += 1) sum += values[random.int(0, values.length - 1)];
    return sum / values.length;
  }).sort((a, b) => a - b);
  return { mean: mean(values), low: means[Math.floor(SAMPLES * 0.025)], high: means[Math.ceil(SAMPLES * 0.975) - 1], n: values.length };
};

export type Verdict = "better" | "worse" | "cannot tell";

/** Below this many shared cases no verdict is given: the interval would mean little. */
export const MIN_CASES = 10;

export const compareScores = (before: Map<string, number>, after: Map<string, number>): Interval & { verdict: Verdict } => {
  const differences = [...before.keys()].filter((id) => after.has(id)).map((id) => after.get(id)! - before.get(id)!);
  const interval = bootstrap(differences);
  const verdict: Verdict =
    differences.length < MIN_CASES ? "cannot tell" : interval.low > 1e-9 ? "better" : interval.high < -1e-9 ? "worse" : "cannot tell";
  return { ...interval, verdict };
};
