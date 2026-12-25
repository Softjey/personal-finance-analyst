import { describe, expect, it } from "vitest";
import { parseMoney, settleClosing } from "./money";

describe("parseMoney", () => {
  it("reads the common ways of writing an amount", () => {
    for (const text of ["1234.5", "1234,50", "1 234,50", "1,234.50", "1.234,50", "1'234.5"]) {
      expect([text, parseMoney(text)]).toEqual([text, 1234.5]);
    }
    expect(parseMoney("1,234,567")).toBe(1234567);
    expect(parseMoney(",5")).toBe(0.5);
    expect(parseMoney("−12")).toBe(-12);
  });

  it("refuses ambiguous, odd and huge input", () => {
    for (const text of ["", "1,234", "12,3,4", "1,23.4,5", "1e5", "0x10", "12.345", "abc", "9999999999999"]) {
      expect([text, parseMoney(text)]).toEqual([text, null]);
    }
  });
});

describe("settleClosing", () => {
  it("ends a period that reaches today at today's balance and keeps the change", () => {
    expect(settleClosing({ opening: 7286.87, closing: 19515.09, change: 12228.22 }, 19515.0600001, 700)).toEqual({
      opening: 7286.84,
      closing: 19515.06,
      change: 12228.22,
    });
  });

  it("leaves a difference too big for rounding", () => {
    const period = { opening: 100, closing: 300, change: 200 };
    expect(settleClosing(period, 250, 10)).toEqual(period);
  });
});
