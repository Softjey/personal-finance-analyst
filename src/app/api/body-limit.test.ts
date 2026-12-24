import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSession, createUser } from "@/lib/auth/session";
import { JSON_BODY_BYTES } from "@/lib/http/body";
import { useTempDataDir } from "@/test-utils";
import { DELETE as deleteAccount } from "./account/route";
import { POST as restore } from "./account/restore/route";
import { POST as addAccount } from "./accounts/route";
import { POST as chat } from "./chat/route";
import { DELETE as revoke, POST as createToken } from "./connections/route";
import { PATCH as editDraft } from "./import/drafts/[id]/route";
import { POST as createDraft } from "./import/drafts/route";
import { POST as addPlanned } from "./planned/route";
import { POST as preferences } from "./preferences/route";
import { POST as addTransaction } from "./transactions/route";

let cookie: string | undefined;
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (cookie ? { value: cookie } : undefined), set: () => {}, delete: () => {} }),
  headers: async () => new Headers(),
}));

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
  cookie = createSession(createUser());
});
afterEach(() => temp.cleanup());

/** Valid JSON one byte over the limit, streamed, so no Content-Length gives it away. */
const huge = () => {
  const bytes = new TextEncoder().encode(`{"a":"${"x".repeat(JSON_BODY_BYTES)}"}`);
  return new Request("http://app.test/api/x", {
    method: "POST",
    headers: { host: "app.test", origin: "http://app.test" },
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    }),
    duplex: "half",
  } as RequestInit);
};
const params = { params: Promise.resolve({ id: "x" }) };

describe("JSON bodies over the shared limit", () => {
  it.each(
    Object.entries({
      "delete account": deleteAccount,
      restore,
      accounts: addAccount,
      chat,
      "new token": createToken,
      "revoke token": revoke,
      "edit draft": (request: Request) => editDraft(request, params),
      "new draft": createDraft,
      planned: addPlanned,
      preferences,
      transactions: addTransaction,
    })
  )("are refused: %s", async (_, route) => {
    expect((await route(huge())).status).toBe(413);
  });
});
