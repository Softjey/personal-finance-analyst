/** The client address behind the host's proxy, and the keyed hash that is all we ever store of it. */
import { createHmac, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isIP } from "node:net";
import path from "node:path";
import { dataDir } from "@/lib/db";

/**
 * Only a header that the proxy in front of the app overwrites can be trusted. Railway's edge sets
 * X-Real-IP (https://docs.railway.com/networking/public-networking/specs-and-limits). Elsewhere
 * nothing is trusted unless TRUSTED_IP_HEADER names the header your own proxy sets.
 */
export const trustedIpHeader = (): string | null => {
  const configured = process.env.TRUSTED_IP_HEADER?.trim().toLowerCase();
  if (configured) return configured;
  return process.env.RAILWAY_PROJECT_ID ? "x-real-ip" : null;
};

/** IPv6 users usually hold a whole /64, so that is the unit that is limited. */
const network = (address: string): string => {
  if (isIP(address) === 4) return address;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return mapped[1];
  const [head, tail] = address.split("%")[0].split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = [...left, ...Array<string>(Math.max(8 - left.length - right.length, 0)).fill("0"), ...right];
  return `${groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(":")}::/64`;
};

export const clientIp = (request: Pick<Request, "headers">): string | null => {
  const header = trustedIpHeader();
  if (!header) return null;
  // In a list, only the last entry was written by our own proxy; earlier ones come from the client.
  const value = request.headers.get(header)?.split(",").at(-1)?.trim();
  return value && isIP(value) ? network(value) : null;
};

const secret = (): string => {
  if (process.env.AI_IP_HASH_SECRET) return process.env.AI_IP_HASH_SECRET;
  const file = path.join(dataDir(), "ip-hash.key");
  try {
    mkdirSync(dataDir(), { recursive: true, mode: 0o700 });
    writeFileSync(file, randomBytes(32).toString("hex"), { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  return readFileSync(file, "utf8");
};

/** Keyed, so the addresses cannot be recovered from the database by trying all of them. */
export const hashIp = (ip: string): string => createHmac("sha256", secret()).update(ip).digest("hex");
