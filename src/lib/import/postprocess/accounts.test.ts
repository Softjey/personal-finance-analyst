import { describe, expect, it } from "vitest";
import { matchAccounts, type ExistingAccount } from "./accounts";
import type { ParsedAccount } from "./schema";

const match = (account: Partial<ParsedAccount>, existing: ExistingAccount[]) =>
  matchAccounts({ accounts: [{ ref: "a", currency: "EUR", ...account }], transactions: [] }, existing)[0];

const IBAN = "DE89 3704 0044 0532 0130 00";
const stored: ExistingAccount = { id: "1", number: "DE89370400440532013000", name: "Holiday fund", currency: "EUR", closingBalance: 250 };

describe("matchAccounts", () => {
  it("matches by number, in any spelling", () => {
    expect(match({ number: IBAN }, [stored])).toMatchObject({ status: "matched", accountId: "1", reason: "number" });
    expect(match({ number: "370400440532013000" }, [stored])).toMatchObject({ status: "matched" });
  });

  it("keeps different numbers, different IBAN check digits and other currencies apart", () => {
    expect(match({ number: "DE12500105170648489890", name: "Holiday fund" }, [stored]).status).toBe("new");
    expect(match({ number: "FR89370400440532013000" }, [stored]).status).toBe("new");
    expect(match({ number: IBAN, currency: "USD" }, [stored]).status).toBe("new");
  });

  it("recognises a full number by the stored last four digits", () => {
    const masked = { ...stored, number: "**** 3000" };
    expect(match({ number: IBAN }, [masked])).toMatchObject({ status: "matched", accountId: "1", reason: "last_digits" });
    expect(match({ number: IBAN }, [masked, { ...masked, id: "2" }])).toMatchObject({ status: "question", reason: "partial_number" });
    expect(match({ number: IBAN, currency: "USD" }, [masked]).status).toBe("new");
    expect(match({ number: "**** 3000", name: "Holiday fund" }, [masked])).toMatchObject({ status: "matched" });
  });

  it("asks about a masked number", () => {
    expect(match({ number: "**** 3000" }, [stored])).toMatchObject({ status: "question", reason: "partial_number" });
    expect(match({ number: "**** 9999" }, [stored]).status).toBe("new");
  });

  it("asks when the stored account has the same name but no number", () => {
    expect(match({ number: IBAN, name: "Holiday fund" }, [{ ...stored, number: undefined }])).toMatchObject({
      status: "question",
      reason: "number_missing",
    });
  });

  it("uses a distinctive name or balance continuity, never a generic name", () => {
    expect(match({ name: "holiday FUND" }, [stored])).toMatchObject({ status: "matched", reason: "name" });
    expect(match({ openingBalance: 250 }, [stored])).toMatchObject({ status: "matched", reason: "balance" });
    expect(match({ name: "Current account" }, [{ ...stored, name: "Current account" }]).status).toBe("question");
    expect(match({}, [stored]).status).toBe("question");
    expect(match({ name: "Car savings" }, [stored]).status).toBe("new");
    expect(match({}, []).status).toBe("new");
  });

  it("asks when two accounts fit or two parsed accounts claim one", () => {
    expect(match({ name: "Holiday fund" }, [stored, { ...stored, id: "2" }])).toMatchObject({ status: "question", candidates: ["1", "2"] });
    const both = matchAccounts(
      { accounts: [{ ref: "a", currency: "EUR", number: IBAN }, { ref: "b", currency: "EUR", number: IBAN }], transactions: [] },
      [stored],
    );
    expect(both.map((item) => item.status)).toEqual(["question", "question"]);
  });
});
