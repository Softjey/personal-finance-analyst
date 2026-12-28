import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as preferences } from "@/app/api/preferences/route";
import { createSession, createUser } from "@/lib/auth/session";
import { SESSION_COOKIE } from "@/lib/auth";
import { buildView } from "@/lib/analytics/view";
import { getDataset } from "@/lib/dataset";
import { createAccount } from "@/lib/dataset/store";
import { filterQuery, parseFilters } from "@/lib/filters";
import { useTempDataDir } from "@/test-utils";
import { eraseData } from "./account";
import { capitalToggles } from "./capital";
import { exportJson } from "./export";
import { importData, parseExport } from "./import";

let session: string | undefined;
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === SESSION_COOKIE && session ? { value: session } : undefined) }),
  headers: async () => new Headers(),
}));

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
  session = undefined;
});
afterEach(() => temp.cleanup());

const save = (body: unknown) =>
  preferences(new Request("http://app.test/api/preferences", { method: "POST", headers: { host: "app.test", origin: "http://app.test" }, body: JSON.stringify(body) }));

describe("the capital switches", () => {
  it("are saved one at a time and start from the defaults", async () => {
    const userId = createUser();
    session = createSession(userId);
    expect(capitalToggles(userId)).toEqual({ investments: false, debts: true, deposits: false });
    expect((await save({ capital: { investments: true } })).status).toBe(200);
    expect((await save({ capital: { debts: false } })).status).toBe(200);
    expect(capitalToggles(userId)).toEqual({ investments: true, debts: false, deposits: false });
    expect((await save({ capital: { other: true } })).status).toBe(400);
    expect((await save({})).status).toBe(400);
  });

  it("are what the figures count unless a view says otherwise", async () => {
    const userId = createUser();
    session = createSession(userId);
    createAccount(userId, { name: "Брокер", currency: "EUR", type: "investment", balance: 10, balanceDate: "2026-01-01" });
    expect(buildView(await getDataset(userId)).accounts).toHaveLength(0);
    await save({ capital: { investments: true } });
    const dataset = await getDataset(userId);
    expect(buildView(dataset).accounts).toHaveLength(1);
    expect(buildView(dataset, { includeInvestments: false }).accounts).toHaveLength(0);
  });

  it("survive «Delete all data» and move with a copy", async () => {
    const from = createUser();
    session = createSession(from);
    await save({ capital: { deposits: true } });
    const to = createUser();
    importData(to, parseExport([...exportJson(from)].join("")));
    expect(capitalToggles(to).deposits).toBe(true);
    eraseData(from);
    expect(capitalToggles(from).deposits).toBe(true);
  });

  it("are left to the settings by an address that does not name them", () => {
    expect(parseFilters("")).toMatchObject({ investments: null, debts: null, deposits: null });
    expect(parseFilters("?investments=0&debts=1")).toMatchObject({ investments: false, debts: true, deposits: null });
    expect(filterQuery(parseFilters("?investments=0&debts=1"))).toBe("?investments=0&debts=1");
  });
});
