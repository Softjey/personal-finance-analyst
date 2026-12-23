/** Fixed-window counters in app.db, for uploads, access-key attempts, OAuth and the like. */
import { openAppDb, transaction } from "@/lib/db";
import { clientIp, hashIp } from "./ip";

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  /** 0 when allowed; otherwise how long until the window ends. */
  retryAfterMs: number;
}

/**
 * Counts one attempt for `key` and says whether it is within `limit` per `windowMs`. Put the purpose
 * in the key ("upload:<userId>"), and hash addresses (`hashIp`) before using them in one. Pass
 * `userId` when the key belongs to a user, so that deleting the account removes the row.
 */
export const rateLimit = (
  key: string,
  limit: number,
  windowMs: number,
  { userId = null, now = Date.now() }: { userId?: string | null; now?: number } = {}
): RateLimitResult => {
  const db = openAppDb();
  return transaction(db, () => {
    db.prepare("DELETE FROM rate_limits WHERE expires_at <= ?").run(now);
    const row = db.prepare("SELECT count, expires_at FROM rate_limits WHERE key = ?").get(key) as
      | { count: number; expires_at: number }
      | undefined;
    const count = row?.count ?? 0;
    const expiresAt = row?.expires_at ?? now + windowMs;
    if (count >= limit) return { ok: false, remaining: 0, retryAfterMs: expiresAt - now };
    db.prepare(
      "INSERT INTO rate_limits (key, user_id, count, expires_at) VALUES (?, ?, 1, ?) " +
        "ON CONFLICT(key) DO UPDATE SET count = count + 1"
    ).run(key, userId, expiresAt);
    return { ok: true, remaining: limit - count - 1, retryAfterMs: 0 };
  });
};

export const tooManyRequests = (retryAfterMs: number): Response =>
  Response.json(
    { error: "rate_limited" },
    { status: 429, headers: { "retry-after": String(Math.ceil(retryAfterMs / 1000)) } }
  );

/**
 * `rateLimit` per client address for a route: a 429 to send back, or null to go on. Without a trusted
 * address header (self-hosting) nothing is limited.
 */
export const limitByIp = (request: Request, purpose: string, limit: number, windowMs: number): Response | null => {
  const ip = clientIp(request);
  if (!ip) return null;
  const result = rateLimit(`${purpose}:${hashIp(ip)}`, limit, windowMs);
  return result.ok ? null : tooManyRequests(result.retryAfterMs);
};
