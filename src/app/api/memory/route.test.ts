import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSession } from "@/lib/auth/session";
import { createAccountId, useTempDataDir } from "@/test-utils";
import { POST } from "../personal/route";
import { GET } from "./route";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
  jar.clear();
});
afterEach(() => temp.cleanup());

const change = async (body: unknown) => {
  const response = await POST(
    new Request("http://app.test/api/personal", {
      method: "POST",
      headers: { origin: "http://app.test", host: "app.test" },
      body: JSON.stringify({ change: body }),
    })
  );
  return { status: response.status, ...((await response.json()) as { ids?: string[]; error?: string }) };
};

const texts = async () => ((await (await GET()).json()) as { memory: { text: string }[] }).memory.map((note) => note.text);

describe("memory notes", () => {
  it("are added, edited in place and deleted by the signed-in person", async () => {
    jar.set("pfa_session", createSession(createAccountId()));
    const { ids } = await change({ type: "memory.add", texts: ["  Rent is a transfer  ", "Żabka is groceries"] });
    expect(await texts()).toEqual(["Rent is a transfer", "Żabka is groceries"]);
    expect((await change({ type: "memory.update", items: [{ id: ids![0], text: "Rent, not a debt" }] })).status).toBe(200);
    expect(await texts()).toEqual(["Rent, not a debt", "Żabka is groceries"]);
    await change({ type: "memory.delete", ids: [ids![1]] });
    expect(await texts()).toEqual(["Rent, not a debt"]);
  });

  it("refuses an empty or unknown note, and a visitor has none", async () => {
    expect(await texts()).toEqual([]);
    expect((await change({ type: "memory.add", texts: ["x"] })).status).toBe(401);
    jar.set("pfa_session", createSession(createAccountId()));
    expect((await change({ type: "memory.add", texts: ["   "] })).status).toBe(400);
    expect((await change({ type: "memory.update", items: [{ id: "note_none", text: "x" }] })).status).toBe(404);
  });
});
