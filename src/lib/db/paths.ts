import path from "node:path";

export const dataDir = (): string => path.resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || "./data");

/** 32 lowercase hex characters. Anything else is rejected before it can reach the filesystem. */
export const USER_ID_PATTERN = /^[0-9a-f]{32}$/;

export const assertUserId = (userId: string): string => {
  if (typeof userId !== "string" || !USER_ID_PATTERN.test(userId)) throw new Error("Invalid user id");
  return userId;
};

export const userDbPath = (userId: string): string => path.join(dataDir(), "users", `${assertUserId(userId)}.db`);
