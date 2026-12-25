import { cookies, headers } from "next/headers";
import type { Account } from "@/lib/account-context";
import { clientIp, hashIp } from "@/lib/ai/ip";
import { rateLimit } from "@/lib/ai/rate-limit";
import { eraseAccount, hasContent } from "@/lib/settings/account";
import { maybeRemoveInactiveAccounts } from "@/lib/settings/retention";
import { createSession, createUser, deleteSession, resolveSession, SESSION_TTL_MS } from "./session";
import { findUser } from "./users";

export { createSecret, deleteUser, hashSecret } from "./session";
export { requireSameOrigin } from "./origin";

export const SESSION_COOKIE = "pfa_session";

/** For pages and reads: the current user (guests included), or null. Never creates anything. */
export const getUserId = async (): Promise<string | null> => {
  // Resolving first records this visit, so the cleanup can never take the current user.
  const userId = resolveSession((await cookies()).get(SESSION_COOKIE)?.value);
  maybeRemoveInactiveAccounts();
  return userId;
};

export const accountOf = (userId: string | null): Account => {
  const email = userId ? (findUser(userId)?.email ?? null) : null;
  return { email, isGuest: userId !== null && email === null, signedIn: email !== null };
};

/** The answer to a guest or a signed-out visitor on a route that needs an account. */
export const signInRequired = (): Response => Response.json({ error: "sign_in_required" }, { status: 401 });

/**
 * For route handlers that store a visitor's own data, use AI or connect an assistant: the account's
 * user id, or the 401 to send back.
 */
export const requireAccountId = async (): Promise<string | Response> => {
  const userId = await getUserId();
  return userId && findUser(userId)?.email ? userId : signInRequired();
};

export const cookieOptions = (maxAge: number) => ({
  httpOnly: true,
  sameSite: "lax" as const,
  // COOKIE_SECURE=0 is for self-hosting over plain http.
  secure: process.env.NODE_ENV === "production" && process.env.COOKIE_SECURE !== "0",
  path: "/",
  maxAge,
});

/** Signs this browser in as `userId` with a new token; its previous session ends. Route handlers only. */
export const startSession = async (userId: string): Promise<void> => {
  const store = await cookies();
  const previous = store.get(SESSION_COOKIE)?.value;
  if (previous) deleteSession(previous);
  store.set(SESSION_COOKIE, createSession(userId), cookieOptions(SESSION_TTL_MS / 1000));
};

export const endSession = async (): Promise<void> => {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) deleteSession(token);
  store.delete(SESSION_COOKIE);
};

/**
 * Signs in to an existing account. A guest of this browser is deleted; when it holds more than demo
 * data, nothing happens ("confirm_guest_data") until the visitor agreed to lose it.
 */
export const signInTo = async (userId: string, discardGuest = false): Promise<"ok" | "confirm_guest_data"> => {
  const current = await getUserId();
  const guest = current && current !== userId && !findUser(current)?.email ? current : null;
  if (guest && !discardGuest && hasContent(guest)) return "confirm_guest_data";
  await startSession(userId);
  if (guest) eraseAccount(guest);
  return "ok";
};

/** Generous, because mobile carriers put many people behind one address. */
export const NEW_USERS_PER_HOUR = 30;

export class NewUserLimitError extends Error {
  constructor(readonly retryAfterMs: number) {
    super("Too many new users from this address");
    this.name = "NewUserLimitError";
  }
}

/**
 * For the demo only, the one route that creates a user on its own: the current user, or a new guest.
 * Throws NewUserLimitError when the address has created too many.
 */
export const ensureGuestId = async (): Promise<string> => {
  const existing = await getUserId();
  if (existing) return existing;
  const ip = clientIp({ headers: await headers() });
  if (ip) {
    const { ok, retryAfterMs } = rateLimit(`new-user:${hashIp(ip)}`, NEW_USERS_PER_HOUR, 60 * 60 * 1000);
    if (!ok) throw new NewUserLimitError(retryAfterMs);
  }
  const userId = createUser();
  await startSession(userId);
  return userId;
};
