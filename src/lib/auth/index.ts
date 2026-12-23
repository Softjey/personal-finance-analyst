import { cookies, headers } from "next/headers";
import { clientIp, hashIp } from "@/lib/ai/ip";
import { rateLimit } from "@/lib/ai/rate-limit";
import { maybeRemoveInactiveAccounts } from "@/lib/settings/retention";
import { createSession, createUser, deleteSession, resolveSession, SESSION_TTL_MS } from "./session";

export { createSecret, deleteUser, findUserByAccessKey, hashSecret, regenerateAccessKey } from "./session";
export { requireSameOrigin } from "./origin";

export const SESSION_COOKIE = "aba_session";

/** For pages and reads: the current user, or null. Never creates anything. */
export const getUserId = async (): Promise<string | null> => {
  // Resolving first records this visit, so the cleanup can never take the current user.
  const userId = resolveSession((await cookies()).get(SESSION_COOKIE)?.value);
  maybeRemoveInactiveAccounts();
  return userId;
};

/** Signs this browser in as `userId` (e.g. after an access key was accepted). Route handlers only. */
export const startSession = async (userId: string): Promise<void> => {
  const store = await cookies();
  store.set(SESSION_COOKIE, createSession(userId), {
    httpOnly: true,
    sameSite: "lax",
    // COOKIE_SECURE=0 is for self-hosting over plain http.
    secure: process.env.NODE_ENV === "production" && process.env.COOKIE_SECURE !== "0",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
};

export const endSession = async (): Promise<void> => {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) deleteSession(token);
  store.delete(SESSION_COOKIE);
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
 * For route handlers that WRITE: the current user, creating an anonymous one on first use. Throws
 * NewUserLimitError when the address has created too many.
 */
export const requireUserId = async (): Promise<string> => {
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
