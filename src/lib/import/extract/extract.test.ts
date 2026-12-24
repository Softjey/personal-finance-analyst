import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { buildPdf, buildXlsx } from "./fixtures/build";
import { extractFile, ExtractError, fingerprint, LIMITS, sampleForAi } from "./index";
import { writeStoredZip } from "./zip";

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
const load = (name: string) => extractFile(name, fixture(name));
const fromText = (text: string) => extractFile("a.csv", new TextEncoder().encode(text));

/** Encodes with a legacy code page by inverting TextDecoder. */
function encode(text: string, encoding: string) {
  const table = new Map(
    Array.from({ length: 256 }, (_, byte) => [new TextDecoder(encoding).decode(new Uint8Array([byte])), byte]),
  );
  return new Uint8Array([...text].map((char) => table.get(char)!));
}

const FIXTURES: [string, number, string[]][] = [
  ["monobank.csv", 4, ["Прикладенко", "Тарас", "537541******1234"]],
  ["privatbank.csv", 3, ["Петренко", "Ірина", "Ігорівна", "380501234567", "4321"]],
  [
    "pl-headerless.csv",
    4, // no column header: the dated summary line counts as a row
    ["1090 0000", "PRZYKŁADOWY", "TESTOWA", "POLNA", "ANNA", "4111 11", "3002 0135"],
  ],
  ["pl-split-amounts.csv", 3, ["1160220200", "Wzorowy", "Adam", "2211400000", "3310500000"]],
  ["mbank.csv", 3, ["PRZYKŁADOWY", "JAN ", "ANNA", "1140 2004", "2211400000"]],
  ["revolut.csv", 4, ["John", "Sample", "*1234"]],
  ["wise.csv", 3, ["Maria", "Example", "JANE", "DOE", "1234567890", "987654321", "GB33BUKB2020"]],
  ["us-bank.csv", 4, ["JOHN", "SAMPLE", "ab12cd34ef", "999888777", "jane", "example.com", "555-010"]],
];

describe.each(FIXTURES)("%s", (name, rowCount, secrets) => {
  it("is extracted and sampled without identifiers", async () => {
    const file = await load(name);
    expect(file.format).toBe("csv");
    const sample = sampleForAi(file);
    expect(sample.rowCount).toBe(rowCount);
    expect(sample.sampleRows.length).toBeGreaterThan(0);
    const shown = JSON.stringify(sample);
    for (const secret of secrets) expect(shown).not.toContain(secret);
  });
});

describe("files that are not statements", () => {
  it("are refused by name or RTF header, even when they would read as text", async () => {
    const text = new TextEncoder().encode("Shopping list\nmilk, 2\nbread, 1\n");
    for (const name of ["notes.docx", "Notes.RTF", "data.json", "scan.png"]) {
      await expect(extractFile(name, text)).rejects.toMatchObject({ code: "unsupported_type" });
    }
    await expect(extractFile("a.txt", new TextEncoder().encode("{\\rtf1\\ansi Hello}"))).rejects.toMatchObject({ code: "unsupported_type" });
  });
});

describe("sampleForAi", () => {
  it("keeps dates, amounts, currencies and merchants", async () => {
    const shown = async (name: string) => JSON.stringify(sampleForAi(await load(name)));
    expect(await shown("monobank.csv")).toMatch(/03\.01\.2026 12:14:05.*Сільпо.*-523\.40/);
    expect(await shown("revolut.csv")).toContain("Uber Eats");
    expect(await shown("pl-headerless.csv")).toContain("BIEDRONKA 1234 WARSZAWA");
    expect(await shown("us-bank.csv")).toContain("WALMART STORE 1234");
    expect(await shown("wise.csv")).toContain("Spotify");
    expect(await shown("mbank.csv")).toContain("1 145,80");
  });

  it("keeps shape and reuses placeholders", async () => {
    const file = await load("pl-split-amounts.csv");
    const { header, sampleRows } = sampleForAi(file);
    expect(header).toEqual(file.rows[0]);
    expect(sampleRows[0][0]).toMatch(/^PL(\d)\1{25}$/);
    expect(sampleRows[1][0]).toBe(sampleRows[0][0]);
    expect(sampleRows[1][5]).toMatch(/^\p{Lu}\p{Ll}{3} \p{Lu}\p{Ll}{6}$/u);
    expect(sampleRows[2][6]).toContain(sampleRows[1][5]);
  });

  it("stays small", async () => {
    const rows = Array.from({ length: 500 }, (_, i) => `2026-01-02,Shop ${i},-1.00`);
    const sample = sampleForAi(await fromText(["Date,Description,Amount", ...rows].join("\n")));
    expect(sample.rowCount).toBe(500);
    expect(sample.sampleRows.length).toBeLessThanOrEqual(8);
  });
});

describe("fingerprint", () => {
  it("ignores preamble values, rows and row counts", async () => {
    const january = readFileSync(new URL("./fixtures/mbank.csv", import.meta.url), "utf8");
    const february = january
      .replaceAll("JAN PRZYKŁADOWY", "ZOFIA WZOROWA-NOWAK")
      .replaceAll(".01.2026", ".02.2026")
      .replaceAll("-01-", "-02-")
      .replace("1 000,00", "9 876,54")
      .replace(/^2026-02-04.*\n/m, "");
    expect(fingerprint(await fromText(february))).toBe(fingerprint(await fromText(january)));
  });

  it("differs between layouts", async () => {
    const hashes = await Promise.all(FIXTURES.map(async ([name]) => fingerprint(await load(name))));
    expect(new Set(hashes).size).toBe(FIXTURES.length);
  });

  it("matches headerless files of one layout", async () => {
    const first = await fromText("2026-01-02;Sklep;-1,00\n2026-01-03;Kino;-2,00");
    const second = await fromText("2026-02-09;Apteka;-7,50");
    expect(fingerprint(second)).toBe(fingerprint(first));
  });
});

describe("text decoding", () => {
  const table = "Дата;Опис;Сума\n01.01.2026;Переказ коштів;-5,00";

  it.each([
    ["utf-8 with BOM", new TextEncoder().encode(`\uFEFF${table}`)],
    ["utf-16le with BOM", new Uint8Array(Buffer.from(`\uFEFF${table}`, "utf16le"))],
    ["utf-16le without BOM", new Uint8Array(Buffer.from(table, "utf16le"))],
    ["utf-16be with BOM", new Uint8Array(Buffer.from(`\uFEFF${table}`, "utf16le").swap16())],
    ["cp1251", encode(table, "windows-1251")],
  ])("reads %s", async (_, bytes) => {
    expect((await extractFile("x", bytes)).rows[1][1]).toBe("Переказ коштів");
  });

  it("reads cp1250", async () => {
    const file = await extractFile("x", encode("Data;Tytuł\n2026-01-01;Opłata za żłobek", "windows-1250"));
    expect(file.rows[1][1]).toBe("Opłata za żłobek");
  });

  it("detects tabs, the sep= hint and plain text", async () => {
    expect((await fromText("a\tb\n1\t2")).format).toBe("tsv");
    expect((await fromText("sep=|\na|b\n1|2")).rows).toEqual([["a", "b"], ["1", "2"]]);
    expect((await fromText("just a line\nand another")).format).toBe("txt");
  });
});

describe("spreadsheets", () => {
  const sheets = {
    UAH: [
      ["Date", "Description", "Amount"],
      [new Date(Date.UTC(2026, 0, 2)), "Market", -10.5],
      [new Date(Date.UTC(2026, 0, 3, 14, 5, 9)), "Big", 1234567.1],
    ],
    USD: [["Date", "Description", "Amount"]],
  };

  it.each([["xlsx"], ["biff8"]] as const)("reads every sheet of %s with plain dates and numbers", async (bookType) => {
    const file = await extractFile("statement.bin", buildXlsx(sheets, bookType));
    expect(file.format).toBe(bookType === "xlsx" ? "xlsx" : "xls");
    expect(file.rows).toEqual([
      ["# sheet: UAH"],
      ["Date", "Description", "Amount"],
      ["2026-01-02", "Market", "-10.5"],
      ["2026-01-03 14:05:09", "Big", "1234567.1"],
      ["# sheet: USD"],
      ["Date", "Description", "Amount"],
    ]);
  });
});

describe("pdf", () => {
  const table: [number, string][][] = [
    [[40, "Account statement"]],
    [[40, "Date"], [130, "Description"], [350, "Debit"], [430, "Credit"], [500, "Balance"]],
    [[40, "2026-01-02"], [130, "Coffee Shop"], [350, "4.50"], [500, "95.50"]],
    [[40, "2026-01-03"], [130, "Salary"], [430, "100.00"], [500, "195.50"]],
  ];

  it("keeps columns, including empty ones", async () => {
    const file = await extractFile("s.pdf", buildPdf([table]));
    expect(file.format).toBe("pdf");
    expect(file.rows.slice(1)).toEqual([
      ["Date", "Description", "Debit", "Credit", "Balance"],
      ["2026-01-02", "Coffee Shop", "4.50", "", "95.50"],
      ["2026-01-03", "Salary", "", "100.00", "195.50"],
    ]);
    const next = await extractFile("t.pdf", buildPdf([table.slice(0, 3), [table[3]]]));
    expect(fingerprint(next)).toBe(fingerprint(file));
  });
});

describe("errors", () => {
  const code = async (bytes: Uint8Array) => {
    const error = await extractFile("statement.csv", bytes).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ExtractError);
    return (error as ExtractError).code;
  };
  const bytes = (text: string) => new TextEncoder().encode(text);
  const zip = (name: string, data: Buffer) => new Uint8Array(writeStoredZip([{ name: Buffer.from(name), data }]));
  /** Turns a stored single-entry zip into a deflated one. */
  function deflatedZip(size: number) {
    const data = deflateSync(Buffer.alloc(size)).subarray(2, -4);
    const out = Buffer.from(zip("xl/workbook.xml", data));
    out.writeUInt16LE(8, 8);
    out.writeUInt16LE(8, out.indexOf("PK\x01\x02") + 10);
    return new Uint8Array(out);
  }

  it("has stable codes", async () => {
    expect(await code(new Uint8Array())).toBe("empty");
    expect(await code(bytes("\n\n  \n"))).toBe("empty");
    expect(await code(new Uint8Array(LIMITS.fileBytes + 1))).toBe("too_big");
    expect(await code(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 1]))).toBe("unsupported_type");
    expect(await code(bytes("<html><body>Saved page</body></html>"))).toBe("unsupported_type");
    expect(await code(bytes("<html><table></table></html>"))).toBe("empty");
    expect(await code(zip("word/document.xml", Buffer.from("x")))).toBe("unsupported_type");
    expect(await code(bytes(`a,b\n${"1,2\n".repeat(LIMITS.rows)}`))).toBe("too_many_rows");
    expect(await code(deflatedZip(LIMITS.unzippedBytes + 1))).toBe("zip_bomb");
    expect(await code(buildPdf([[]]))).toBe("scanned_pdf");
    expect(await code(buildPdf(Array.from({ length: LIMITS.pdfPages + 1 }, () => [])))).toBe("too_many_pages");
    expect(await code(bytes("%PDF-1.4\ngarbage"))).toBe("corrupt");
    expect(await code(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2]))).toBe("corrupt");
    const broken = zip("xl/workbook.xml", Buffer.from("x"));
    broken.fill(0xff, broken.length - 6, broken.length - 2);
    expect(await code(broken)).toBe("corrupt");
    expect(await code(bytes("a,b\n" + "\n".repeat(LIMITS.rows * 2) + "1,2"))).toBe("too_many_rows");
    const locked = zip("xl/workbook.xml", Buffer.from("x"));
    locked[Buffer.from(locked).indexOf("PK\x01\x02") + 8] = 1;
    expect(await code(locked)).toBe("encrypted");
  });
});
