import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSession, createUser } from "@/lib/auth/session";
import { safeNext } from "@/lib/auth/next";
import { registerClient } from "@/lib/oauth/clients";
import { createAccountId, useTempDataDir } from "@/test-utils";
import AuthorizePage from "./page";

let session: string | undefined;
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (session ? { value: session } : undefined) }),
  headers: async () => new Headers({ host: "app.test" }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
  session = undefined;
});
afterEach(() => temp.cleanup());

const query = () => ({
  response_type: "code",
  client_id: registerClient({ redirect_uris: ["http://localhost/callback"] }).client_id,
  redirect_uri: "http://localhost:5000/callback",
  scope: "read write",
  state: "a b&c=d/?#",
  code_challenge: "a".repeat(43),
  code_challenge_method: "S256",
  resource: "http://app.test/api/mcp",
});

describe("the consent page", () => {
  it("sends a visitor without an account to sign in, and gets the whole request back", async () => {
    const original = query();
    for (const who of [undefined, () => createSession(createUser())]) {
      session = who?.();
      const thrown = await AuthorizePage({ searchParams: Promise.resolve(original) }).then(
        () => null,
        (error: Error) => error.message
      );
      const url = new URL(thrown!.replace("redirect:", ""), "http://app.test");
      expect(url.pathname).toBe("/sign-in");
      const back = safeNext(url.searchParams.get("next"));
      expect(Object.fromEntries(new URL(back, "http://app.test").searchParams)).toEqual(original);
    }
  });

  it("shows the request to an account", async () => {
    session = createSession(createAccountId());
    await expect(AuthorizePage({ searchParams: Promise.resolve(query()) })).resolves.toBeDefined();
  });

  it("gives the address only of a website it does not know", async () => {
    session = createSession(createAccountId());
    const shown = async (redirectUri: string) => {
      const client = registerClient({ redirect_uris: [redirectUri] });
      const params = { ...query(), client_id: client.client_id, redirect_uri: redirectUri };
      const page = await AuthorizePage({ searchParams: Promise.resolve(params) });
      return page.props.unknownSite;
    };
    await expect(shown("https://evil.example/callback")).resolves.toBe("evil.example");
    await expect(shown("https://claude.ai/api/mcp/auth_callback")).resolves.toBeNull();
    await expect(shown("http://localhost:5000/callback")).resolves.toBeNull();
  });
});
