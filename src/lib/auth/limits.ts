/** Limits of sign-in, sign-up and password routes, by address and by email. */
import { clientIp, hashIp } from "@/lib/ai/ip";
import { rateLimit, tooManyRequests } from "@/lib/ai/rate-limit";

export const AUTH_WINDOW_MS = 15 * 60 * 1000;

/** Without a trusted client address everyone shares one bucket, ten times larger. */
export const limitAddress = (request: Request, purpose: string, perIp: number, windowMs = AUTH_WINDOW_MS): Response | null => {
  const ip = clientIp(request);
  const result = ip
    ? rateLimit(`${purpose}:${hashIp(ip)}`, perIp, windowMs)
    : rateLimit(`${purpose}:all`, perIp * 10, windowMs);
  return result.ok ? null : tooManyRequests(result.retryAfterMs);
};

/** Stored hashed, like addresses: the table holds no email of someone who has no account. */
export const limitEmail = (email: string, purpose: string, limit: number, windowMs = AUTH_WINDOW_MS): Response | null => {
  const result = rateLimit(`${purpose}:${hashIp(email)}`, limit, windowMs);
  return result.ok ? null : tooManyRequests(result.retryAfterMs);
};
