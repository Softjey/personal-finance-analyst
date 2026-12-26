import { describe, expect, it } from "vitest";
import { cleanMerchant, merchantName } from "./merchant";

describe("cleanMerchant", () => {
  it.each([
    ["ZAKUP KARTĄ LIDL SP. Z O.O. WARSZAWA PL", "Lidl Warszawa"],
    ["PRZELEW ZUS SKŁADKI 01/2026", "Zus Składki"],
    ["PRZELEW ZUS SKŁADKI 12/2026", "Zus Składki"],
    ["PRZELEW WYCHODZĄCY JAN WZOROWY CZYNSZ NAJMU 12/2026", "Jan Wzorowy Czynsz Najmu"],
    ["ZAKUP KARTĄ SPOTIFY P0A1B2C3 STOCKHOLM SE", "Spotify Stockholm"],
    ["PLATNOSC KARTA 4111 **** 1111 ZABKA 1234 KRAKOW PL", "Zabka Krakow"],
    ["CARD PAYMENT TO ACME LTD 2026-03-01 REF 99812345", "Acme Ref"],
    ["ОПЛАТА ТОВ СІЛЬПО 4521", "Сільпо"],
    ["PRZELEW WŁASNY DOŁADOWANIE KARTY EUR", "Doładowanie Karty EUR"],
  ])("%s", (raw, shown) => expect(cleanMerchant(raw)).toBe(shown));

  it("leaves names that are already names", () => {
    for (const name of ["Netflix.com", "7-Eleven", "Office 365", "Apteka 24", "Poster Studio", "Rent, Maple Street apartment"]) {
      expect(cleanMerchant(name)).toBe(name);
    }
  });

  it("keeps the original when almost nothing would be left", () => {
    expect(cleanMerchant("PRZELEW 12/2026")).toBe("PRZELEW 12/2026");
    expect(cleanMerchant("BLIK")).toBe("BLIK");
  });

  it("does not touch a name given by hand or by a rule", () => {
    expect(merchantName({ merchant: "Flat 12/2026", description: "PRZELEW X" })).toBe("Flat 12/2026");
    expect(merchantName({ merchant: "PRZELEW ZUS 01/2026", description: "PRZELEW ZUS 01/2026" })).toBe("Zus");
    expect(merchantName({ merchant: "LIDL SP. Z O.O.", description: "ZAKUP", counterparty: "LIDL SP. Z O.O." })).toBe("Lidl");
  });
});
