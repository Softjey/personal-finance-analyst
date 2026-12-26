import { describe, expect, it } from "vitest";
import { cleanMerchant } from "@/lib/merchant";
import { shopText } from "./shop-text";

const of = (raw: string) => shopText(raw, cleanMerchant(raw));

describe("shopText", () => {
  it("leaves out what changes from payment to payment", () => {
    expect(of("PRZELEW WYCHODZĄCY JAN WZOROWY CZYNSZ NAJMU 12/2026")).toBe("Jan Wzorowy Czynsz Najmu");
    expect(of("ZAKUP KARTĄ LIDL SP. Z O.O. WARSZAWA PL")).toBe("Lidl");
    expect(of("ZAKUP KARTĄ SPOTIFY P0A1B2C3 STOCKHOLM SE")).toBe("Spotify");
  });
});
