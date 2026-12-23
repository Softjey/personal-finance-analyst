/**
 * Removes accounts nobody has used for INACTIVE_ACCOUNT_DAYS (0 or unset: never). There is no cron:
 * a request triggers it, at most once per interval, a bounded number of accounts at a time.
 * "Used" means opened in a browser or read by a connected assistant.
 */
import { forgetOldUsage } from "@/lib/ai/allowance";
import { openAppDb } from "@/lib/db";
import { eraseAccount } from "./account";

const DAY_MS = 24 * 60 * 60 * 1000;
const INTERVAL_MS = 60 * 60 * 1000;
export const CLEANUP_BATCH = 50;

/** Anything but a positive whole number means "never": a typo must not delete data. */
export const inactiveAccountDays = (raw = process.env.INACTIVE_ACCOUNT_DAYS): number => {
  const days = Number(raw?.trim() || 0);
  return Number.isSafeInteger(days) && days > 0 ? days : 0;
};

export const removeInactiveAccounts = (now = Date.now()): number => {
  const days = inactiveAccountDays();
  if (!days) return 0;
  const stale = openAppDb()
    .prepare(
      `SELECT id FROM users u WHERE MAX(
         COALESCE(u.last_seen_at, u.created_at),
         COALESCE((SELECT MAX(MAX(t.created_at, COALESCE(t.last_used_at, 0))) FROM oauth_tokens t WHERE t.user_id = u.id), 0)
       ) < ? LIMIT ?`
    )
    .all(now - days * DAY_MS, CLEANUP_BATCH) as { id: string }[];
  for (const { id } of stale) eraseAccount(id);
  return stale.length;
};

let nextRun = 0;

/** Safe to call on every request: it never throws and runs rarely. */
export const maybeRemoveInactiveAccounts = (now = Date.now()): void => {
  if (now < nextRun) return;
  nextRun = now + INTERVAL_MS;
  try {
    // Model calls also do this, but without any the IP hashes would outlive their week.
    forgetOldUsage(openAppDb(), now);
    removeInactiveAccounts(now);
  } catch (error) {
    console.error("inactive account cleanup failed:", error instanceof Error ? error.name : typeof error);
  }
};
