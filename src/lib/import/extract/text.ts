import Papa from "papaparse";
import { ExtractError, LIMITS, type ExtractedFile } from "./types";

/** Legacy code pages: Cyrillic words are runs of high bytes, Polish diacritics sit between ASCII letters. */
function legacyEncoding(bytes: Uint8Array): "windows-1250" | "windows-1251" {
  let high = 0;
  let adjacent = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] < 0xc0) continue;
    high++;
    if (bytes[i - 1] >= 0xc0 || bytes[i + 1] >= 0xc0) adjacent++;
  }
  return adjacent > high / 2 ? "windows-1251" : "windows-1250";
}

export function decodeText(bytes: Uint8Array): string {
  const decode = (encoding: string, fatal = false) => new TextDecoder(encoding, { fatal }).decode(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return decode("utf-16le");
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return decode("utf-16be");

  // UTF-16 without BOM: mostly-ASCII text has a zero in every other byte.
  const sample = bytes.subarray(0, 4096);
  const zeros = [0, 0];
  sample.forEach((byte, i) => {
    if (byte === 0) zeros[i % 2]++;
  });
  if (zeros[1] > sample.length / 5 && zeros[0] === 0) return decode("utf-16le");
  if (zeros[0] > sample.length / 5 && zeros[1] === 0) return decode("utf-16be");

  try {
    return decode("utf-8", true);
  } catch {
    return decode(legacyEncoding(bytes));
  }
}

const parse = (text: string, delimiter: string, preview: number) =>
  Papa.parse<string[]>(text, { delimiter, preview }).data;

/** The delimiter that gives the most consistent and widest table wins; "" means plain lines. */
function detectDelimiter(text: string): string {
  const head = text.slice(0, 64 * 1024);
  let best = { delimiter: "", score: 0 };
  for (const delimiter of [";", ",", "\t", "|"]) {
    const widths = new Map<number, number>();
    for (const row of parse(head, delimiter, 200)) {
      if (row.length > 1) widths.set(row.length, (widths.get(row.length) ?? 0) + 1);
    }
    for (const [width, count] of widths) {
      const score = count * (width - 1);
      if (score > best.score) best = { delimiter, score };
    }
  }
  return best.delimiter;
}

export function extractText(bytes: Uint8Array): Omit<ExtractedFile, "name"> {
  let text = decodeText(bytes).replace(/^\uFEFF/, "");
  const controls = text.slice(0, 64 * 1024).match(/[\x00-\x08\x0E-\x1F]/g)?.length ?? 0;
  if (text.includes("\0") || controls > 8) throw new ExtractError("unsupported_type");
  // HTML or XML dressed up as a spreadsheet is not a delimited file.
  if (/^\s*<(\?xml|!doctype|html|table)/i.test(text)) throw new ExtractError("unsupported_type");

  const hint = /^sep=(.)\r?\n/i.exec(text);
  if (hint) text = text.slice(hint[0].length);
  const delimiter = hint?.[1] ?? detectDelimiter(text);
  const lines = delimiter
    ? parse(text, delimiter, LIMITS.rows * 2)
    : text.split(/\r\n|\r|\n/, LIMITS.rows * 2).map((line) => [line]);
  // Parsing stopped at the cap: refuse rather than silently drop the rest.
  if (lines.length >= LIMITS.rows * 2) throw new ExtractError("too_many_rows");
  const rows = lines.filter((row) => row.some((cell) => cell.trim() !== ""));
  const format = delimiter === "\t" ? "tsv" : delimiter ? "csv" : "txt";
  return { format, rows, text };
}
