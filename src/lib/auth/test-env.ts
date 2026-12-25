/** A browser for route tests: its cookies and the requests it sends. */
import { resolveSession } from "./session";

/** Spelled out: importing @/lib/auth here would loop through the next/headers mock. */
export const SESSION_COOKIE = "pfa_session";

export const jar = new Map<string, string>();

export const cookieMock = {
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
  headers: async () => new Headers(),
};

export const ORIGIN = "http://app.test";

export const post = (path: string, body: unknown, { origin = ORIGIN, ip = "203.0.113.7" } = {}): Request =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: { host: "app.test", origin, "x-real-ip": ip },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

export const answer = async (response: Response | Promise<Response>): Promise<[number, string | undefined]> => {
  const done = await response;
  return [done.status, ((await done.json()) as { error?: string }).error];
};

export const currentUser = (): string | null => resolveSession(jar.get(SESSION_COOKIE));
