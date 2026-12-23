import { afterEach, describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { buildPdf } from "./fixtures/build";
import { extractFile, workerLimits } from "./index";

const bytes = (text: string) => new TextEncoder().encode(text);
const fromText = (text: string) => extractFile("a.csv", bytes(text));
const rowsOf = async (text: string) => (await fromText(text)).rows;
const defaults = { ...workerLimits };
afterEach(() => void Object.assign(workerLimits, defaults));

describe("delimited text", () => {
  it("is not split at commas inside semicolon values", async () => {
    const rows = await rowsOf("Data;Opis;Kwota;Saldo\n2026-01-02;Sklep, ul. A, Warszawa, PL;-1,00;5,00\n2026-01-03;Kino, Kraków, PL, x;-2,00;3,00");
    expect(rows[1]).toEqual(["2026-01-02", "Sklep, ul. A, Warszawa, PL", "-1,00", "5,00"]);
  });

  it("survives stray and unescaped quotes", async () => {
    const rows = await rowsOf('Data;Opis;Kwota\n2026-01-02;"Sklep" Biedronka;-1,00\n2026-01-03;"ТОВ "Ромашка"";-2,00\n2026-01-04;"Kino;-3,00\n"2026-01-05";Bar;-4,00');
    expect(rows.slice(1)).toEqual([
      ["2026-01-02", '"Sklep" Biedronka', "-1,00"],
      ["2026-01-03", 'ТОВ "Ромашка"', "-2,00"],
      ["2026-01-04", '"Kino', "-3,00"],
      ["2026-01-05", "Bar", "-4,00"],
    ]);
  });

  it("keeps quoted delimiters, quotes, newlines and empty fields", async () => {
    const rows = await rowsOf('Date,Desc,Amount\r\n2026-01-02,"a ""b"", c\r\nd","-1,50"\r\n2026-01-03,"",\r\n2026-01-04,12" pipe,-2\r\n');
    expect(rows.slice(1)).toEqual([
      ["2026-01-02", 'a "b", c\r\nd', "-1,50"],
      ["2026-01-03", "", ""],
      ["2026-01-04", '12" pipe', "-2"],
    ]);
  });

  it("handles mixed line endings", async () => {
    const rows = await rowsOf("Klient;x\r\nData;Opis;Kwota\n2026-01-02;a;-1\n2026-01-03;b;-2\r");
    expect(rows).toEqual([["Klient", "x"], ["Data", "Opis", "Kwota"], ["2026-01-02", "a", "-1"], ["2026-01-03", "b", "-2"]]);
  });

  it("reads ISO-8859-2", async () => {
    // "Płatność za gaz" with ś = 0xB6 and ć = 0xE6.
    const data = new Uint8Array([...bytes("a;b\n1;P"), 0xb3, ...bytes("atno"), 0xb6, 0xe6, ...bytes(" za gaz")]);
    expect((await extractFile("x", data)).rows[1][1]).toBe("Płatność za gaz");
  });
});

describe("markup saved as .xls", () => {
  const html = `<html><head><meta http-equiv="Content-Type" content="text/html; charset=windows-1250"><style>td{}</style></head>
    <body><p>Account statement</p><script>document.write("<td>x</td>")</script>
    <table><tr><th>Date</th><th colspan="2">Description</th><th>Amount</th></tr>
    <tr><td rowspan=2>01.02.2026</td><td>Caf&eacute; &amp; bar</td><td></td><td>-1&nbsp;234,50</td></tr>
    <tr><td>two<br>lines</td><td>&#x142;</td><td>007</td></tr></table></body></html>`;

  it("keeps cell text exactly, without converting it", async () => {
    const file = await extractFile("s.xls", bytes(html));
    expect(file.format).toBe("xls");
    expect(file.rows).toEqual([
      ["Account statement"],
      ["Date", "Description", "", "Amount"],
      ["01.02.2026", "Caf&eacute; & bar", "", "-1\u00a0234,50"],
      ["", "two lines", "ł", "007"],
    ]);
  });

  it("stays fast on broken markup", async () => {
    const hostile = `<table><tr><td>${"<a".repeat(500_000)}<script>${"<".repeat(500_000)}`;
    const started = Date.now();
    await extractFile("s.xls", bytes(hostile)).catch(() => {});
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("reads Excel 2003 XML", async () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Date", "Amount"], ["2026-01-02", -1.5]]), "s");
    const xml = XLSX.write(book, { type: "string", bookType: "xlml" }) as string;
    expect((await extractFile("s.xls", bytes(xml))).rows).toEqual([["Date", "Amount"], ["2026-01-02", "-1.5"]]);
  });
});

describe("large sheets and PDFs", () => {
  it("keeps rows that sit far below a gap", async () => {
    const sheet = XLSX.utils.aoa_to_sheet([["a"]]);
    XLSX.utils.sheet_add_aoa(sheet, [["late", 1]], { origin: "A60000" });
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "s");
    const data = new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" }));
    expect((await extractFile("s.xlsx", data)).rows).toEqual([["a"], ["late", "1"]]);
  });

  it("keeps PDF columns when a description runs into the next one", async () => {
    const head: [number, string][] = [[40, "Date"], [130, "Description"], [350, "Debit"], [430, "Credit"], [500, "Balance"]];
    const long = "A very long description of a payment that runs into the debit column zzz";
    const file = await extractFile(
      "s.pdf",
      buildPdf([
        [head, [[40, "2026-01-02"], [130, "Coffee"], [350, "4.50"], [500, "95.50"]]],
        [head, [[40, "2026-01-03"], [130, long], [430, "1.00"], [500, "96.50"]], [[40, "2026-01-04"], [130, "Salary"], [430, "100.00"], [500, "196.50"]]],
      ]),
    );
    expect(file.rows.slice(3)).toEqual([
      ["2026-01-03", long, "", "1.00", "96.50"],
      ["2026-01-04", "Salary", "", "100.00", "196.50"],
    ]);
  });
});

describe("worker limits", () => {
  it("stops at the wall clock and frees the slot", async () => {
    workerLimits.timeoutMs = 1;
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => fromText("a,b\n1,2")));
    expect(results.map((r) => r.status === "rejected" && r.reason.code)).toEqual(Array(5).fill("timeout"));
    Object.assign(workerLimits, defaults);
    expect(await rowsOf("a,b\n1,2")).toHaveLength(2);
  });

  it("stops a file that needs too much memory", async () => {
    workerLimits.heapMb = 16;
    const big = `a,b\n${"x,y\n".repeat(49_000)}`.replaceAll("x", "x".repeat(150));
    await expect(fromText(big)).rejects.toMatchObject({ code: "too_big" });
  });

  it("refuses work beyond the queue", async () => {
    Object.assign(workerLimits, { concurrency: 1, maxQueue: 1 });
    const results = await Promise.allSettled(Array.from({ length: 3 }, () => fromText("a,b\n1,2")));
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled", "rejected"]);
  });

  it("does not detach the caller's buffer", async () => {
    const data = bytes("a,b\n1,2");
    await extractFile("a.csv", data);
    expect(data.length).toBe(7);
  });
});

describe("encoding guess", () => {
  const encode = (text: string, encoding: string) => {
    const table = new Map(
      Array.from({ length: 256 }, (_, byte) => [new TextDecoder(encoding).decode(new Uint8Array([byte])), byte]),
    );
    return new Uint8Array([...text].map((char) => table.get(char)!));
  };
  const cell = async (data: Uint8Array) => (await extractFile("a.csv", data)).rows[1][1];

  it.each([
    ["windows-1251", "Кіно і я"],
    ["windows-1251", "Їжа"],
    ["windows-1250", "Opłata za żółć"],
    ["windows-1250", "ZWRÓĆ ŁÓŻKO"],
  ])("reads %s: %s", async (encoding, text) => {
    expect(await cell(encode(`Date;Desc\n2026-01-01;${text}`, encoding))).toBe(text);
  });

  it("stays UTF-8 when a bank cuts one character in half", async () => {
    const cut = [...bytes("Дата;Опис\n2026-01-01;Переказ коштів на картку і")].slice(0, -1);
    expect(await cell(new Uint8Array(cut))).toContain("Переказ коштів на картку");
  });
});
