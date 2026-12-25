import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AccountsPage from "@/app/(dashboard)/accounts/page";
import ChatPage from "@/app/(dashboard)/chat/page";
import { createSession, createUser } from "@/lib/auth/session";
import { openAppDb } from "@/lib/db";
import { useTempDataDir } from "@/test-utils";

let token: string | undefined;
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (token ? { value: token } : undefined) }),
  headers: async () => new Headers(),
}));

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
  token = undefined;
});
afterEach(() => temp.cleanup());

const signInAs = (email: string | null) => {
  const userId = createUser();
  if (email) openAppDb().prepare("UPDATE users SET email = ? WHERE id = ?").run(email, userId);
  token = createSession(userId);
};
/** The address a page redirects to, or null when it renders. */
const sentTo = async (page: () => Promise<unknown>): Promise<string | null> => {
  try {
    await page();
    return null;
  } catch (error) {
    return (error as { digest: string }).digest.split(";")[2];
  }
};
const chat = (draft?: string) => () => ChatPage({ searchParams: Promise.resolve({ draft }) });
const accounts = (add?: string) => () => AccountsPage({ searchParams: Promise.resolve({ add }) });

describe("pages where work starts", () => {
  it("send a signed-out visitor and a guest to create an account first, with the way back", async () => {
    for (const session of ["none", "guest"]) {
      if (session === "guest") signInAs(null);
      expect(await sentTo(chat())).toBe("/sign-in?next=%2Fchat&mode=signup");
      expect(await sentTo(chat("abc"))).toMatch(/^\/sign-in\?next=%2Fchat/);
      expect(await sentTo(accounts("1"))).toBe("/sign-in?next=%2Faccounts%3Fadd%3D1&mode=signup");
      // Looking at accounts (demo, or the start block) needs no account.
      expect(await sentTo(accounts())).toBeNull();
    }
  });

  it("open for an account", async () => {
    signInAs("someone@example.test");
    expect(await sentTo(chat())).toBeNull();
    expect(await sentTo(accounts("1"))).toBeNull();
  });
});
