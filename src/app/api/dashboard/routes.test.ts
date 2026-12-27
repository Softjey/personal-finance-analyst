import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSession } from "@/lib/auth/session";
import { createChart } from "@/lib/dashboard/store";
import type { DashboardState } from "@/lib/dashboard/types";
import { createAccountId, useTempDataDir } from "@/test-utils";
import { POST as restore } from "./charts/[id]/restore/route";
import { DELETE as remove } from "./charts/[id]/route";
import { DELETE as reset, PUT as save } from "./layout/route";
import { GET as read } from "./route";

const jar = new Map<string, string>();
const sent = new Headers();
vi.mock("next/headers", () => ({
  headers: async () => sent,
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

const signIn = () => {
  const user = createAccountId();
  jar.set("pfa_session", createSession(user));
  return user;
};
const request = (method: string, body?: unknown, origin = "http://app.test") =>
  new Request("http://app.test/api", { method, headers: { origin, host: "app.test" }, body: body === undefined ? undefined : JSON.stringify(body) });
const state = async () => (await (await read()).json()) as DashboardState;
const layout = { version: 1, items: [{ id: "capital", width: 6 }] };

describe("dashboard routes", () => {
  it("need an account and the own origin", async () => {
    expect((await read()).status).toBe(401);
    expect((await save(request("PUT", { layout }))).status).toBe(401);
    signIn();
    expect((await save(request("PUT", { layout }, "http://evil.test"))).status).toBe(403);
    expect((await reset(request("DELETE", undefined, "http://evil.test"))).status).toBe(403);
  });

  it("save, refuse and reset the layout", async () => {
    signIn();
    expect((await save(request("PUT", { layout }))).status).toBe(200);
    expect((await state()).layout).toEqual(layout);
    for (const items of [[{ id: "nope", width: 6 }], [{ id: "capital", width: 5 }], [layout.items[0], layout.items[0]]]) {
      expect((await save(request("PUT", { layout: { version: 1, items } }))).status).toBe(400);
    }
    expect((await reset(request("DELETE"))).status).toBe(200);
    expect((await state()).customized).toBe(false);
  });

  it("delete and restore the person's own chart only", async () => {
    const owner = signIn();
    const { id } = createChart(owner, { title: "Coffee", definition: { query: null, code: "draw()" }, createdBy: "chat" });
    const context = { params: Promise.resolve({ id }) };
    const cookie = new Map(jar);
    signIn();
    expect((await remove(request("DELETE"), context)).status).toBe(404);
    jar.set("pfa_session", cookie.get("pfa_session") ?? "");
    expect((await remove(request("DELETE"), context)).status).toBe(200);
    expect((await state()).charts).toEqual([]);
    expect((await restore(request("POST"), context)).status).toBe(200);
    expect((await state()).charts).toHaveLength(1);
  });
});
