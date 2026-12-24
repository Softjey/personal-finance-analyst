import { afterEach, describe, expect, it } from "vitest";
import { deleteUser } from "@/lib/auth/session";
import { openAppDb } from "@/lib/db";
import { AllowanceError, getAllowance, MIN_REQUEST, reserve, settle, RESERVATION_TTL_MS, WEEK_MS } from "./allowance";
import { priceUsage, knownPrice } from "./pricing";
import { newUser, NOW, rows, setupAiEnv } from "./test-env";

let env: ReturnType<typeof setupAiEnv> | undefined;
afterEach(() => {
  env?.cleanup();
  env = undefined;
});

/** Without cache writes, output weighs 5 input tokens on Claude: this is `tokens` weighted units. */
const output = (tokens: number) => ({ inputTokens: 0, outputTokens: tokens / 5 });
const reasonOf = (work: () => unknown) => {
  try {
    work();
  } catch (error) {
    if (error instanceof AllowanceError) return error.reason;
    throw error;
  }
  return null;
};

describe("pricing", () => {
  it("weights cache and output by their real price", () => {
    const price = knownPrice("claude-sonnet-5-6");
    const result = priceUsage(price, { inputTokens: 10_000, outputTokens: 1000, cacheReadTokens: 8000, cacheWriteTokens: 1000 });
    expect(result.weighted).toBe(1000 + 400 + 1250 + 5000);
    expect(result.costUsd).toBeCloseTo((1000 * 2 + 8000 * 0.1 + 1000 * 2.5 + 1000 * 10) / 1e6, 10);
  });

  it("charges Haiku's long-prompt price above 100K, cached tokens included", () => {
    const price = knownPrice("claude-haiku-5-5");
    const short = priceUsage(price, { inputTokens: 100_000, outputTokens: 0 });
    const long = priceUsage(price, { inputTokens: 100_001, outputTokens: 0, cacheReadTokens: 100_000 });
    expect(short.weighted).toBe(100_000);
    expect(long.weighted).toBe(50_005);
  });
});

describe("weekly allowance", () => {
  it("is used up when less is left than the smallest useful request reserves", () => {
    env = setupAiEnv({ AI_WEEKLY_TOKENS: "200000" });
    const userId = newUser();
    const state = () => getAllowance(userId, { now: NOW, request: MIN_REQUEST });
    expect(state().available).toBe(true);
    settle(reserve({ userId, ip: null, estimate: output(170_000), now: NOW }), output(170_000));
    expect(state()).toMatchObject({ available: false, reason: "user_limit", remaining: 30_000 });
  });

  it("never lets parallel reservations overspend", async () => {
    env = setupAiEnv({ AI_WEEKLY_TOKENS: "1000" });
    const userId = newUser();
    const results = await Promise.all(
      Array.from({ length: 50 }, async () => {
        await Promise.resolve();
        return reasonOf(() => reserve({ userId, ip: null, estimate: output(100), now: NOW }));
      })
    );
    expect(results.filter((reason) => reason === null)).toHaveLength(10);
    expect(results.filter((reason) => reason === "user_limit")).toHaveLength(40);
    expect(getAllowance(userId, { now: NOW })).toMatchObject({ used: 1000, remaining: 0, available: false });
  });

  it("settles to real usage, only once, and releases when nothing was spent", () => {
    env = setupAiEnv({ AI_WEEKLY_TOKENS: "1000" });
    const userId = newUser();
    const first = reserve({ userId, ip: null, estimate: output(600), now: NOW });
    const second = reserve({ userId, ip: null, estimate: output(400), now: NOW });
    settle(first, output(100));
    settle(first, output(900));
    settle(second, null);
    expect(getAllowance(userId, { now: NOW })).toMatchObject({ limit: 1000, used: 100, remaining: 900, available: true });
  });

  it("resets a week after the account's start", () => {
    env = setupAiEnv({ AI_WEEKLY_TOKENS: "1000" });
    const userId = newUser(NOW);
    settle(reserve({ userId, ip: null, estimate: output(1000), now: NOW }), output(1000));
    expect(getAllowance(userId, { now: NOW + 1 })).toMatchObject({ reason: "user_limit", resetsAt: NOW + WEEK_MS });
    expect(getAllowance(userId, { now: NOW + WEEK_MS })).toMatchObject({ used: 0, resetsAt: NOW + 2 * WEEK_MS });
  });

  it("forgets abandoned reservations, keeping their cost in the budget", () => {
    env = setupAiEnv({ AI_WEEKLY_TOKENS: "1000", AI_DAILY_BUDGET_USD: "0.0025" });
    const userId = newUser();
    reserve({ userId, ip: null, estimate: output(1000), now: NOW });
    const later = NOW + RESERVATION_TTL_MS;
    expect(getAllowance(userId, { now: later })).toMatchObject({ used: 0, available: true });
    // 1000 units are $0.002, still counted against the day.
    expect(reasonOf(() => reserve({ userId, ip: null, estimate: output(500), now: later }))).toBe("daily_budget");
  });

  it("is unlimited by default but still records usage", () => {
    env = setupAiEnv();
    const userId = newUser();
    reserve({ userId, ip: null, estimate: output(10_000_000), now: NOW });
    expect(getAllowance(userId, { now: NOW })).toMatchObject({ limit: null, remaining: null, available: true });
    expect(rows()).toHaveLength(1);
  });

  it("says when AI is not configured", () => {
    env = setupAiEnv({ AI_API_KEY: "" });
    expect(getAllowance(null)).toMatchObject({ available: false, reason: "not_configured", resetsAt: null });
  });
});

describe("per-IP cap", () => {
  it("is shared by new accounts from one address and lifts as old usage leaves the window", () => {
    env = setupAiEnv({ AI_WEEKLY_TOKENS: "1000", AI_IP_WEEKLY_TOKENS: "1500" });
    const ip = "203.0.113.7";
    settle(reserve({ userId: newUser(), ip, estimate: output(1000), now: NOW }), output(1000));
    settle(reserve({ userId: newUser(), ip, estimate: output(500), now: NOW + 5 }), output(500));
    const third = newUser();
    expect(reasonOf(() => reserve({ userId: third, ip, estimate: output(100), now: NOW + 10 }))).toBe("ip_limit");
    expect(getAllowance(third, { ip, now: NOW + 10 })).toMatchObject({ reason: "ip_limit", resetsAt: NOW + WEEK_MS });
    expect(getAllowance(third, { ip: "203.0.113.8", now: NOW + 10 }).available).toBe(true);
    expect(getAllowance(third, { ip, now: NOW + WEEK_MS }).available).toBe(true);
  });

  it("survives account deletion, never stores the address and drops the hash after a week", () => {
    env = setupAiEnv({ AI_WEEKLY_TOKENS: "1000", AI_IP_WEEKLY_TOKENS: "1000" });
    const ip = "203.0.113.7";
    const userId = newUser();
    settle(reserve({ userId, ip, estimate: output(1000), now: NOW }), output(1000));
    deleteUser(userId);
    expect(reasonOf(() => reserve({ userId: newUser(), ip, estimate: output(1), now: NOW }))).toBe("ip_limit");
    expect(JSON.stringify(rows())).not.toContain(ip);
    reserve({ userId: newUser(), ip: null, estimate: output(1), now: NOW + WEEK_MS });
    expect(openAppDb().prepare("SELECT ip_hash FROM ai_usage").all().every((row) => row.ip_hash === null)).toBe(true);
  });
});

describe("global budget", () => {
  it("caps the day and the month across users", () => {
    env = setupAiEnv({ AI_DAILY_BUDGET_USD: "0.01", AI_MONTHLY_BUDGET_USD: "0.02" });
    // 5000 units on Sonnet = $0.01.
    const spend = (now: number) => settle(reserve({ userId: newUser(), ip: null, estimate: output(5000), now }), output(5000));
    spend(NOW);
    expect(getAllowance(null, { now: NOW })).toMatchObject({ reason: "daily_budget", resetsAt: Date.UTC(2026, 5, 11) });
    const tomorrow = Date.UTC(2026, 5, 11, 1);
    spend(tomorrow);
    expect(getAllowance(null, { now: tomorrow })).toMatchObject({ reason: "monthly_budget", resetsAt: Date.UTC(2026, 6, 1) });
    expect(getAllowance(null, { now: Date.UTC(2026, 6, 1) }).available).toBe(true);
  });
});
