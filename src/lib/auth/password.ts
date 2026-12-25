/**
 * Password hashing with scrypt. It runs on the libuv thread pool, so requests keep being served, and
 * only a few run at once: each takes 32 MB, and a flood of sign-ins must not take the server down.
 */
import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { PASSWORD_MAX, PASSWORD_MIN } from "./rules";

export { PASSWORD_MAX, PASSWORD_MIN };

/** OWASP's lower-memory scrypt setting (N=2^15, r=8, p=3). */
const COST = { N: 2 ** 15, r: 8, p: 3 };
const KEY_BYTES = 32;

export const PARALLEL_HASHES = 2;
export const QUEUED_HASHES = 32;

export class BusyError extends Error {
  constructor() {
    super("Too many password checks at once");
    this.name = "BusyError";
  }
}

let running = 0;
const waiting: (() => void)[] = [];

const derive = async (password: string, salt: Buffer, { N, r, p }: typeof COST): Promise<Buffer> => {
  if (running >= PARALLEL_HASHES) {
    if (waiting.length >= QUEUED_HASHES) throw new BusyError();
    // The finishing hash hands its place over, so `running` stays as it is.
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else running += 1;
  try {
    const options: ScryptOptions = { N, r, p, maxmem: 256 * N * r };
    return await new Promise<Buffer>((resolve, reject) =>
      scrypt(password.normalize("NFKC"), salt, KEY_BYTES, options, (error, key) => (error ? reject(error) : resolve(key)))
    );
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
};

export const hashPassword = async (password: string): Promise<string> => {
  const salt = randomBytes(16);
  const key = await derive(password, salt, COST);
  return ["scrypt", COST.N, COST.r, COST.p, salt.toString("base64url"), key.toString("base64url")].join("$");
};

/** Checked when there is no account, so that the answer takes as long as for a wrong password. */
let dummy: Promise<string> | undefined;

export const verifyPassword = async (password: string, stored: string | null): Promise<boolean> => {
  const [, N, r, p, salt, key] = (stored ?? (await (dummy ??= hashPassword("no such account")))).split("$");
  const actual = await derive(password, Buffer.from(salt, "base64url"), { N: Number(N), r: Number(r), p: Number(p) });
  return timingSafeEqual(actual, Buffer.from(key, "base64url")) && stored !== null;
};
