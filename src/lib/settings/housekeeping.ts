/**
 * What the privacy page promises to delete by a certain age is deleted on a timer, also when nobody
 * visits: statement files and unfinished imports, hashed IP addresses, and unused accounts.
 */
import { sweepExpired } from "@/lib/import/service";
import { maybeRemoveInactiveAccounts } from "./retention";

/** Both jobs run at most once an hour however often this is called. */
const TICK_MS = 10 * 60 * 1000;

export const runHousekeeping = (now = Date.now()): void => {
  maybeRemoveInactiveAccounts(now);
  try {
    sweepExpired(now);
  } catch (error) {
    console.error("housekeeping failed:", error instanceof Error ? error.name : typeof error);
  }
};

export const startHousekeeping = (): void => {
  runHousekeeping();
  setInterval(runHousekeeping, TICK_MS).unref();
};
