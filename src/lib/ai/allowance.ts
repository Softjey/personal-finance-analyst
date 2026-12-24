/**
 * Weekly allowance per user, a rolling weekly cap per IP and the global USD budget. Every model call
 * is one `ai_usage` row: reserved before the call, settled with real usage after it. node:sqlite is
 * synchronous and the check and insert share one write transaction, so parallel calls cannot
 * overspend. A reservation never settled (crash, hang) stops counting against the user after
 * RESERVATION_TTL_MS, but stays in the global budget, because the money may have been spent.
 */
import { openAppDb, transaction, type Database } from "@/lib/db";
import { aiConfig, type AiConfig } from "./config";
import { hashIp } from "./ip";
import { priceUsage, type TokenUsage } from "./pricing";

const DAY_MS = 24 * 60 * 60 * 1000;
export const WEEK_MS = 7 * DAY_MS;
export const RESERVATION_TTL_MS = 15 * 60 * 1000;
/**
 * The smallest request worth making: the chat's instructions and tools alone are about this long.
 * With less left than it reserves, AI is shown as used up instead of failing on the first message.
 */
export const MIN_REQUEST: TokenUsage = { inputTokens: 10_000, cacheWriteTokens: 10_000, outputTokens: 8192 };
/** Longer than any calendar month, which the monthly budget needs. */
const USAGE_RETENTION_MS = 35 * DAY_MS;

export type UnavailableReason = "not_configured" | "user_limit" | "ip_limit" | "daily_budget" | "monthly_budget";

export interface Allowance {
  available: boolean;
  reason: UnavailableReason | null;
  /** Cost-weighted tokens per week; null = unlimited. */
  limit: number | null;
  used: number;
  remaining: number | null;
  /** When the blocking limit lifts, or else when the user's week ends. Epoch ms. */
  resetsAt: number | null;
}

export class AllowanceError extends Error {
  constructor(
    readonly reason: UnavailableReason,
    readonly resetsAt: number | null
  ) {
    super(`AI allowance unavailable: ${reason}`);
    this.name = "AllowanceError";
  }
}

export interface Reservation {
  id: number;
  /** The reserved amount in cost-weighted tokens, and its price. */
  tokens: number;
  costUsd: number;
}

/** A user's week starts at the weekday and time their account was created. */
const userWindow = (db: Database, userId: string | null, now: number): { start: number; end: number } | null => {
  const row = userId
    ? (db.prepare("SELECT created_at FROM users WHERE id = ?").get(userId) as { created_at: number } | undefined)
    : undefined;
  if (!row) return null;
  const start = row.created_at + Math.floor((now - row.created_at) / WEEK_MS) * WEEK_MS;
  return { start, end: start + WEEK_MS };
};

const LIVE = "(settled = 1 OR created_at > ?)";

const userUsed = (db: Database, userId: string | null, since: number, now: number): number =>
  Number(
    (
      db
        .prepare(`SELECT COALESCE(SUM(charged_tokens), 0) AS total FROM ai_usage WHERE user_id = ? AND created_at >= ? AND ${LIVE}`)
        .get(userId, since, now - RESERVATION_TTL_MS) as { total: number }
    ).total
  );

/** Rows of this address in the last week, oldest first. */
const ipRows = (db: Database, ipHash: string, now: number) =>
  db
    .prepare(`SELECT created_at, charged_tokens FROM ai_usage WHERE ip_hash = ? AND created_at > ? AND ${LIVE} ORDER BY created_at`)
    .all(ipHash, now - WEEK_MS, now - RESERVATION_TTL_MS) as { created_at: number; charged_tokens: number }[];

const spentSince = (db: Database, since: number): number =>
  Number(
    (db.prepare("SELECT COALESCE(SUM(cost_usd), 0) AS total FROM ai_usage WHERE created_at >= ?").get(since) as { total: number })
      .total
  );

interface Check {
  allowance: Allowance;
  /** The first limit that `tokens`/`costUsd` more would break, if any. */
  blocked: { reason: UnavailableReason; resetsAt: number | null } | null;
}

const check = (
  db: Database,
  config: AiConfig,
  who: { userId: string | null; ipHash: string | null },
  need: { tokens: number; costUsd: number },
  now: number
): Check => {
  const window = userWindow(db, who.userId, now);
  const limit = config.weeklyTokens || null;
  const used = window ? userUsed(db, who.userId, window.start, now) : 0;
  const date = new Date(now);
  const day = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const month = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  const nextMonth = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);

  // `need` is 0 for a plain status query: then a limit blocks once it is reached, not only when exceeded.
  const over = (spent: number, more: number, cap: number) => (more > 0 ? spent + more > cap : spent >= cap);

  const blocked = ((): Check["blocked"] => {
    if (!config.model) return { reason: "not_configured", resetsAt: null };
    if (config.monthlyBudgetUsd && over(spentSince(db, month), need.costUsd, config.monthlyBudgetUsd)) {
      return { reason: "monthly_budget", resetsAt: nextMonth };
    }
    if (config.dailyBudgetUsd && over(spentSince(db, day), need.costUsd, config.dailyBudgetUsd)) {
      return { reason: "daily_budget", resetsAt: day + DAY_MS };
    }
    if (limit && over(used, need.tokens, limit)) return { reason: "user_limit", resetsAt: window?.end ?? null };
    if (config.ipWeeklyTokens && who.ipHash) {
      const rows = ipRows(db, who.ipHash, now);
      let total = rows.reduce((sum, row) => sum + row.charged_tokens, 0);
      if (over(total, need.tokens, config.ipWeeklyTokens)) {
        // Rolling window: it lifts when enough of the oldest rows have left it.
        const freeing = rows.find((row) => !over((total -= row.charged_tokens), need.tokens, config.ipWeeklyTokens));
        return { reason: "ip_limit", resetsAt: freeing ? freeing.created_at + WEEK_MS : null };
      }
    }
    return null;
  })();

  return {
    blocked,
    allowance: {
      available: !blocked,
      reason: blocked?.reason ?? null,
      limit,
      used,
      remaining: limit === null ? null : Math.max(limit - used, 0),
      resetsAt: blocked ? blocked.resetsAt : (window?.end ?? null),
    },
  };
};

/**
 * `userId` is null for a visitor who has not written anything yet. With `request`, a limit counts as
 * reached when that request no longer fits; without it, only when nothing is left.
 */
export const getAllowance = (
  userId: string | null,
  options: { ip?: string | null; now?: number; request?: TokenUsage } = {}
): Allowance => {
  const ipHash = options.ip ? hashIp(options.ip) : null;
  const config = aiConfig();
  const { weighted, costUsd } = options.request ? priceUsage(config.price, options.request) : { weighted: 0, costUsd: 0 };
  return check(openAppDb(), config, { userId, ipHash }, { tokens: weighted, costUsd }, options.now ?? Date.now()).allowance;
};

/** Drops IP hashes after a week and old usage rows, as the privacy page promises. */
export const forgetOldUsage = (db: Database, now: number): void => {
  db.prepare("UPDATE ai_usage SET ip_hash = NULL WHERE created_at <= ? AND ip_hash IS NOT NULL").run(now - WEEK_MS);
  db.prepare("DELETE FROM ai_usage WHERE created_at < ?").run(now - USAGE_RETENTION_MS);
};

/**
 * Sets aside the most one model call can cost: `inputTokens` of prompt and `outputTokens` of answer.
 * Throws AllowanceError when that does not fit. Always `settle` the result.
 */
export const reserve = (request: {
  userId: string;
  ip: string | null;
  estimate: TokenUsage;
  now?: number;
}): Reservation => {
  const { userId, ip, estimate, now = Date.now() } = request;
  const config = aiConfig();
  const ipHash = ip ? hashIp(ip) : null;
  const need = priceUsage(config.price, estimate);
  const tokens = need.weighted;
  const db = openAppDb();
  return transaction(db, () => {
    forgetOldUsage(db, now);
    const { blocked } = check(db, config, { userId, ipHash }, { tokens, costUsd: need.costUsd }, now);
    if (blocked) throw new AllowanceError(blocked.reason, blocked.resetsAt);
    const { lastInsertRowid } = db
      .prepare("INSERT INTO ai_usage (user_id, ip_hash, created_at, charged_tokens, cost_usd) VALUES (?, ?, ?, ?, ?)")
      .run(userId, ipHash, now, tokens, need.costUsd);
    return { id: Number(lastInsertRowid), tokens, costUsd: need.costUsd };
  });
};

/**
 * Replaces the reservation with what was really used; null = nothing was spent. Later calls do nothing.
 * `estimated`: the provider never said, so the user pays `usage` but the budgets keep the reserved
 * worst case (an interrupted call may have been thinking for thousands of tokens we never saw).
 */
export const settle = (reservation: Reservation, usage: TokenUsage | null, { estimated = false } = {}): void => {
  const actual = priceUsage(aiConfig().price, usage ?? { inputTokens: 0, outputTokens: 0 });
  openAppDb()
    .prepare(
      "UPDATE ai_usage SET settled = 1, charged_tokens = ?, cost_usd = ?, input_tokens = ?, output_tokens = ?, " +
        "cache_read_tokens = ?, cache_write_tokens = ? WHERE id = ? AND settled = 0"
    )
    .run(
      actual.weighted,
      estimated ? Math.max(actual.costUsd, reservation.costUsd) : actual.costUsd,
      usage?.inputTokens ?? 0,
      usage?.outputTokens ?? 0,
      usage?.cacheReadTokens ?? 0,
      usage?.cacheWriteTokens ?? 0,
      reservation.id
    );
};
