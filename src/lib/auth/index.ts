import { cookies } from "next/headers";
import { createSession, createUser, deleteSession, resolveSession, SESSION_TTL_MS } from "./session";

export { createSecret, deleteUser, findUserByAccessKey, hashSecret, regenerateAccessKey } from "./session";
export { requireSameOrigin } from "./origin";

export const SESSION_COOKIE = "aba_session";

/** For pages and reads: the current user, or null. Never creates anything. */
export const getUserId = async (): Promise<string | null> =>
  resolveSession((await cookies()).get(SESSION_COOKIE)?.value);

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

/** For route handlers that WRITE: the current user, creating an anonymous one on first use. */
export const requireUserId = async (): Promise<string> => {
  const existing = await getUserId();
  if (existing) return existing;
  const userId = createUser();
  await startSession(userId);
  return userId;
};
