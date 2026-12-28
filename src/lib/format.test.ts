import { afterEach, describe, expect, it } from "vitest";
import { formatDate, formatMoney, formatMoneyCompact, formatMonth, formatRate, formatShort, setFormatLocale } from "./format";

const plain = (text: string) => text.replace(/\s/g, " ");

afterEach(() => setFormatLocale("uk-UA"));

describe("formatMoney", () => {
  it("uses one minus sign and none for what rounds to zero", () => {
    for (const locale of ["uk-UA", "en-US"]) {
      setFormatLocale(locale);
      for (const currency of ["EUR", "PLN", "UAH"]) {
        expect(formatMoney(-950, currency)).toContain("−");
        expect(formatMoney(-950, currency)).not.toContain("-");
        expect(formatMoneyCompact(-1500)).not.toContain("-");
        expect(formatMoney(-0, currency)).toBe(formatMoney(0, currency));
        expect(formatMoney(-0.001, currency)).toBe(formatMoney(0, currency));
      }
    }
  });
});

it("writes the amount, then the currency code, in every language", () => {
  setFormatLocale("uk-UA");
  expect([plain(formatMoney(9183, "PLN")), plain(formatMoney(-143.5, "EUR"))]).toEqual(["9 183 PLN", "−143,50 EUR"]);
  setFormatLocale("en-US");
  expect(plain(formatMoney(9183, "PLN"))).toBe("9,183 PLN");
});

describe("dates and months", () => {
  it("are written the way the language writes them", () => {
    setFormatLocale("uk-UA");
    expect([formatDate("2026-06-15"), plain(formatMonth("2026-06"))]).toEqual(["15.06.2026", "черв. 2026"]);
    setFormatLocale("en-US");
    expect([formatDate("2026-06-05"), formatMonth("2026-06")]).toEqual(["Jun 05, 2026", "Jun 2026"]);
  });

  it("leave other labels alone", () => {
    for (const label of ["Q2 2026", "01.06.25", "", "—"]) expect([formatDate(label), formatMonth(label)]).toEqual([label, label]);
  });
});

it("keeps enough digits of a small exchange rate", () => {
  setFormatLocale("en-US");
  expect(formatRate(0.0208, "EUR")).toBe("0.0208\u00a0EUR");
});

it("shortens thousands the way the language writes them", () => {
  setFormatLocale("uk-UA");
  expect([plain(formatShort(2500)), formatShort(129.99)]).toEqual(["2,5 тис.", "130"]);
  setFormatLocale("en-US");
  expect(formatShort(2500)).toBe("2.5K");
});
