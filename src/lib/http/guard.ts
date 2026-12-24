/** What keeps one visitor from taking the server away from the others. */
import { statfsSync } from "node:fs";
import { clientIp, hashIp } from "@/lib/ai/ip";
import { limitByIp } from "@/lib/ai/rate-limit";
import { dataDir } from "@/lib/db";

/** Generous: reviewing an import is one request per click, and one address can be a whole office. */
export const WRITES_PER_WINDOW = 1200;
const WINDOW_MS = 10 * 60 * 1000;

/**
 * The general limit of routes that change data, checked right after the origin and before anything
 * is read. Like every limit by address, it needs a trusted client-address header.
 */
export const limitWrites = (request: Request): Response | null => limitByIp(request, "write", WRITES_PER_WINDOW, WINDOW_MS);

const slots = ((globalThis as { __slots?: Map<string, number> }).__slots ??= new Map<string, number>());

const count = (key: string, step: 1 | -1): void => {
  const next = (slots.get(key) ?? 0) + step;
  if (next > 0) slots.set(key, next);
  else slots.delete(key);
};

/**
 * One of a few places for requests that hold a large body in memory: the release function, or null
 * when the server (or this address) already has its share running.
 */
export const claimSlot = (
  request: Request,
  purpose: string,
  { total, perIp }: { total: number; perIp: number }
): (() => void) | null => {
  const ip = clientIp(request);
  const own = ip ? `${purpose}:${hashIp(ip)}` : null;
  if ((slots.get(purpose) ?? 0) >= total || (own && (slots.get(own) ?? 0) >= perIp)) return null;
  const keys = own ? [purpose, own] : [purpose];
  for (const key of keys) count(key, 1);
  return () => keys.forEach((key) => count(key, -1));
};

const DEFAULT_MIN_FREE_MB = 200;

/**
 * True when the data volume is nearly full. New data is then refused, because a disk without space
 * breaks sign-in and every other write for everybody. `MIN_FREE_DISK_MB=0` turns the check off.
 */
export const diskLow = (): boolean => {
  const configured = Number(process.env.MIN_FREE_DISK_MB?.trim() || DEFAULT_MIN_FREE_MB);
  const minimum = Number.isFinite(configured) && configured >= 0 ? configured : DEFAULT_MIN_FREE_MB;
  if (!minimum) return false;
  try {
    const volume = statfsSync(dataDir());
    return volume.bavail * volume.bsize < minimum * 1024 * 1024;
  } catch {
    // No data directory yet: nothing has been written.
    return false;
  }
};

export const diskFull = (): Response => Response.json({ error: "busy" }, { status: 503 });
