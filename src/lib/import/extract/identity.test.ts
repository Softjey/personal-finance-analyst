import { describe, expect, it } from "vitest";
import { extractFile, fingerprint, sampleForAi, type ExtractedFile } from "./index";

const fromText = (text: string) => extractFile("a.csv", new TextEncoder().encode(text));
const masked = (cell: string) =>
  sampleForAi({ name: "a", format: "csv", text: "", rows: [["Date", "Description", "Amount"], ["2026-01-02", cell, "-1.00"]] })
    .sampleRows[0][1];
describe("fingerprint of headerless files", () => {
  it("does not depend on which optional columns a month fills", async () => {
    const january = await fromText('02-01-2026,02-01-2026,CARD,,,"-1,50","4,50",1,\n03-01-2026,03-01-2026,CARD,,,"-1,50","3,00",2,');
    const february = await fromText('02-02-2026,02-02-2026,TRANSFER,ANNA TESTOWA,22 1140 0000 0000 3002 0135 5387,"-1,50","4,50",1,');
    expect(fingerprint(february)).toBe(fingerprint(january));
  });
});

describe("masking", () => {
  it.each([
    ["Sent to @john_smith", "john"],
    ["Перевод 0501234567 Сидоренко", "Сидоренко"],
    ["Zwrot Kowalskiego za obiad", "Kowalskiego"],
    ["Оплата послуг Тарасович", "Тарасович"],
    ["Переказ Петренко І.І.", "Петренко"],
  ])("hides the person in %s", (cell, secret) => expect(masked(cell)).not.toContain(secret));

  it("hides a name repeated without its diacritics", () => {
    const rows = [["Właściciel", "Zielińska Agnieszka"], ["Data", "Opis", "Kwota"], ["2026-01-02", "przelew od zielinska", "-1,00"]];
    const sample = sampleForAi({ name: "a", format: "csv", text: "", rows });
    expect(JSON.stringify(sample)).not.toContain("zielinska");
  });

  it("hides a surname in a two-cell line mistaken for the column header", () => {
    const rows = [["Клієнт", "Мельник"], ["01.02.2026", "АТБ", "-1,00"]];
    expect(JSON.stringify(sampleForAi({ name: "a", format: "csv", text: "", rows }))).not.toContain("Мельник");
  });

  it("keeps the yyyymmdd date format visible", () => {
    const file: ExtractedFile = { name: "a", format: "csv", text: "", rows: [["20260102", "Sklep", "-1,00"]] };
    expect(sampleForAi(file).sampleRows[0][0]).toBe("20260102");
  });
});
