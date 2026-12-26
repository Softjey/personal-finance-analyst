/** Deterministic random numbers, so that every run sees the same synthetic data. */
import { createHash } from "node:crypto";

export const hashInt = (text: string): number => createHash("sha256").update(text).digest().readUInt32BE(0);

export interface Rng {
  next: () => number;
  int: (min: number, max: number) => number;
  money: (min: number, max: number) => number;
  pick: <T>(items: readonly T[]) => T;
  chance: (probability: number) => boolean;
}

export const rng = (seed: string): Rng => {
  let state = hashInt(seed) || 1;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  return {
    next,
    int,
    money: (min, max) => int(Math.round(min * 100), Math.round(max * 100)) / 100,
    pick: (items) => items[int(0, items.length - 1)],
    chance: (probability) => next() < probability,
  };
};

export const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;
