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

/** Attempts on one email from all addresses together: what a guesser with many addresses gets. */
export const EMAIL_ATTEMPTS_ANY_ADDRESS = 100;

/**
 * Sign-in attempts on one account. Counted per address and email, so that a stranger who keeps
 * typing wrong passwords does not lock the owner out; a higher cap counts all addresses together.
 */
export const limitSignIn = (request: Request, email: string): Response | null => {
  const ip = clientIp(request);
  if (!ip) return limitEmail(email, "sign-in-email", 10);
  return limitEmail(`${ip} ${email}`, "sign-in-email", 10) ?? limitEmail(email, "sign-in-any", EMAIL_ATTEMPTS_ANY_ADDRESS);
};
