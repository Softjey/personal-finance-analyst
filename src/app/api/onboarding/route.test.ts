import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSession, createUser } from "@/lib/auth/session";
import { createAccountUser } from "@/lib/auth/users";
import { cookieMock, jar, ORIGIN, post, SESSION_COOKIE } from "@/lib/auth/test-env";
import { createAccount, getSetting } from "@/lib/dataset/store";
import { pendingOnboarding } from "@/lib/onboarding/state";
import { eraseData } from "@/lib/settings/account";
import { useTempDataDir } from "@/test-utils";
import { GET, POST } from "./route";

vi.mock("next/headers", () => cookieMock);

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
  jar.clear();
});
afterEach(() => temp.cleanup());

const signedUp = (guest: string | null = null) => {
  const userId = createAccountUser(guest, { email: "new@example.com" });
  jar.set(SESSION_COOKIE, createSession(userId));
  return userId;
};
const save = (body: unknown, origin = ORIGIN) => POST(post("/api/onboarding", body, { origin }));

describe("the first sign-in", () => {
  it("starts with every new account, a former guest's too", () => {
    expect(pendingOnboarding(signedUp(createUser()))).toEqual({ step: "currency", banks: [], assistant: null });
  });

  it("is not for a guest", async () => {
    const guest = createUser();
    jar.set(SESSION_COOKIE, createSession(guest));
    expect(pendingOnboarding(guest)).toBeNull();
    expect((await GET()).status).toBe(401);
    expect((await save({ step: "banks" })).status).toBe(401);
  });

  it("keeps the step and the answers, so that it resumes", async () => {
    const userId = signedUp();
    await save({ step: "banks", displayCurrency: "PLN" });
    await save({ step: "business", banks: ["mbank"] });
    await save({ step: "assistant", hasBusiness: true });
    await save({ step: "tour", assistant: "claude" });
    expect(pendingOnboarding(userId)).toEqual({ step: "tour", banks: ["mbank"], assistant: "claude" });
    expect(getSetting(userId, "displayCurrency")).toBe("PLN");
    expect(getSetting(userId, "hasBusiness")).toBe(true);
  });

  it("does not come back once finished", async () => {
    const userId = signedUp();
    await save({ step: "done" });
    expect(await (await save({ step: "currency" })).json()).toEqual({ step: "done" });
    expect(pendingOnboarding(userId)).toBeNull();
  });

  it("survives «Delete all data»", () => {
    const userId = signedUp();
    eraseData(userId);
    expect(pendingOnboarding(userId)?.step).toBe("currency");
  });

  it("tells when the data has arrived", async () => {
    const userId = signedUp();
    expect(await (await GET()).json()).toEqual({ connections: [], uploads: [], hasData: false });
    createAccount(userId, { name: "mBank", currency: "PLN" });
    expect(await (await GET()).json()).toMatchObject({ hasData: true });
  });

  it("refuses another site and an unknown step", async () => {
    signedUp();
    expect((await save({ step: "done" }, "http://evil.test")).status).toBe(403);
    expect((await save({ step: "elsewhere" })).status).toBe(400);
  });
});
