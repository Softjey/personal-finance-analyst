import { beforeAll, describe, expect, it } from "vitest";
import { formatMoney, formatMoneyWhole, setFormatLocale } from "@/lib/format";
import { moneyParts } from "@/lib/money-parts";

beforeAll(() => setFormatLocale("en-US"));

describe("moneyParts", () => {
  it("shows the base currency as it is", () => {
    expect(moneyParts({ amount: -14.5, currency: "PLN", base: "PLN", rate: 1 })).toEqual({ main: `−${formatMoney(14.5, "PLN")}`, exact: null });
  });

  it("shows another currency converted to whole units, with the exact amount", () => {
    expect(moneyParts({ amount: 500, currency: "EUR", base: "PLN", rate: 4.3012, signed: true })).toEqual({
      main: `≈ +${formatMoneyWhole(2150.6, "PLN")}`,
      exact: `+${formatMoney(500, "EUR")}`,
    });
  });

  it("gives zero no sign", () => {
    expect(moneyParts({ amount: 0, currency: "PLN", base: "PLN", rate: 1, signed: true }).main).toBe(formatMoney(0, "PLN"));
  });
});
