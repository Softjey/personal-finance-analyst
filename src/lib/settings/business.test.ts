import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth/session";
import { openUserDb } from "@/lib/db";
import { getDataset } from "@/lib/dataset";
import { createAccount, setSetting } from "@/lib/dataset/store";
import { useTempDataDir } from "@/test-utils";
import { HAS_BUSINESS_SETTING, hasBusiness } from "./business";
import { exportJson } from "./export";
import { importData, parseExport } from "./import";

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => void (temp = useTempDataDir()));
afterEach(() => temp.cleanup());

describe("«У мене є бізнес»", () => {
  it("is off until there is a business account, and then what the person chose", async () => {
    const userId = createUser();
    expect(hasBusiness(userId)).toBe(false);
    createAccount(userId, { name: "Особистий", currency: "UAH", kind: "Personal" });
    expect(hasBusiness(userId)).toBe(false);
    createAccount(userId, { name: "ФОП", currency: "UAH", kind: "Business" });
    expect(hasBusiness(userId)).toBe(true);
    setSetting(userId, HAS_BUSINESS_SETTING, false);
    expect(hasBusiness(userId)).toBe(false);
    expect((await getDataset(userId)).hasBusiness).toBe(false);
    openUserDb(userId).prepare("DELETE FROM accounts").run();
    setSetting(userId, HAS_BUSINESS_SETTING, true);
    expect((await getDataset(userId)).hasBusiness).toBe(true);
  });

  it("moves with a copy of the data", () => {
    const from = createUser();
    setSetting(from, HAS_BUSINESS_SETTING, false);
    const to = createUser();
    importData(to, parseExport([...exportJson(from)].join("")));
    createAccount(to, { name: "ФОП", currency: "UAH", kind: "Business" });
    expect(hasBusiness(to)).toBe(false);
  });
});
