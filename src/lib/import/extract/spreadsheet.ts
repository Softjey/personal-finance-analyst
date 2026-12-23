import * as XLSX from "xlsx";
import * as codepages from "xlsx/dist/cpexcel.full.mjs";
import { ExtractError, LIMITS, type ExtractedFile } from "./types.ts";
import { readZip, writeStoredZip } from "./zip.ts";

XLSX.set_cptable(codepages);

const pad = (value: number, length = 2) => String(value).padStart(length, "0");

/** ISO date/time for date cells, plain "." decimals for numbers. */
function cellText(cell: XLSX.CellObject, date1904: boolean): string {
  if (cell.v === undefined || cell.t === "e" || cell.t === "z") return "";
  if (cell.t === "b") return cell.v ? "TRUE" : "FALSE";
  if (cell.v instanceof Date) return cell.v.toISOString().replace("T00:00:00.000Z", "").replace(/\.\d+Z$/, "").replace("T", " ");
  if (cell.t !== "n") return String(cell.v);
  const value = cell.v as number;
  if (cell.z !== undefined && XLSX.SSF.is_date(String(cell.z))) {
    const d = XLSX.SSF.parse_date_code(value, { date1904 });
    if (d) {
      const day = `${pad(d.y, 4)}-${pad(d.m)}-${pad(d.d)}`;
      const time = `${pad(d.H)}:${pad(d.M)}:${pad(d.S)}`;
      if (value < 1) return time;
      return value % 1 === 0 ? day : `${day} ${time}`;
    }
  }
  const rounded = Number(value.toPrecision(15));
  const plain = String(rounded);
  return plain.includes("e") ? rounded.toFixed(Math.abs(rounded) < 1 ? 10 : 0) : plain;
}

export function readWorkbook(data: Uint8Array, format: "xls" | "xlsx"): Omit<ExtractedFile, "name"> {
  let book: XLSX.WorkBook;
  try {
    book = XLSX.read(data, {
      type: "array",
      dense: true,
      cellNF: true,
      cellFormula: false,
      cellHTML: false,
    });
  } catch (error) {
    const encrypted = /password|encrypt/i.test((error as Error).message);
    throw new ExtractError(encrypted ? "encrypted" : "corrupt");
  }

  const date1904 = Boolean(book.Workbook?.WBProps?.date1904);
  const rows: string[][] = [];
  let chars = 0;
  for (const name of book.SheetNames) {
    const sheetRows: string[][] = [];
    // Visit only cells that exist: the declared sheet range can be astronomically large.
    book.Sheets[name]?.["!data"]?.forEach((cells) => {
      const row: string[] = [];
      cells?.forEach((cell, column) => {
        if (column >= LIMITS.columns) throw new ExtractError("too_big");
        const text = cellText(cell, date1904);
        chars += text.length;
        if (chars > LIMITS.textChars) throw new ExtractError("too_big");
        if (text.trim() !== "") row[column] = text;
      });
      if (row.length > 0) sheetRows.push(Array.from(row, (value) => value ?? ""));
    });
    if (sheetRows.length === 0) continue;
    if (book.SheetNames.length > 1) rows.push([`# sheet: ${name}`]);
    for (const row of sheetRows) rows.push(row);
    if (rows.length > LIMITS.rows) throw new ExtractError("too_many_rows");
  }
  return { format, rows, text: rows.map((row) => row.join("\t")).join("\n") };
}

export function extractZip(bytes: Uint8Array) {
  let entries: ReturnType<typeof readZip>;
  try {
    entries = readZip(bytes);
  } catch (error) {
    // Offsets pointing outside the file surface as RangeError.
    throw error instanceof ExtractError ? error : new ExtractError("corrupt");
  }
  if (!entries.some(({ name }) => /^xl\/workbook\.(xml|bin)$/i.test(name.toString()))) {
    throw new ExtractError("unsupported_type");
  }
  return readWorkbook(writeStoredZip(entries), "xlsx");
}

/** Old OLE container: either a BIFF workbook or an encrypted modern one. */
export function extractCompound(bytes: Uint8Array) {
  let paths: string[];
  try {
    paths = XLSX.CFB.read(bytes, { type: "array" }).FullPaths as string[];
  } catch {
    throw new ExtractError("corrupt");
  }
  if (paths.some((path) => path.includes("EncryptionInfo"))) throw new ExtractError("encrypted");
  if (!paths.some((path) => /\/(Workbook|Book)$/i.test(path))) throw new ExtractError("unsupported_type");
  return readWorkbook(bytes, "xls");
}
