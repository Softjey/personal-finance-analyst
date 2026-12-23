import { parseDelimited } from "./csv.ts";
import { htmlRows } from "./html.ts";
import { readWorkbook } from "./spreadsheet.ts";
import { ExtractError, LIMITS, type ExtractedFile } from "./types.ts";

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

function isLatin2(bytes: Uint8Array): boolean {
  const letter = (byte: number) => (byte | 0x20) >= 0x61 && (byte | 0x20) <= 0x7a;
  if (bytes.some((byte) => [0x8c, 0x8f, 0x9c, 0x9f, 0xb9].includes(byte))) return false;
  return bytes.some((byte, i) => (byte === 0xb1 || byte === 0xb6) && (letter(bytes[i - 1]) || letter(bytes[i + 1])));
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
    // ISO-8859-2 puts ą and ś where the Windows code page has ± and ¶.
    if (isLatin2(bytes)) return decode("iso-8859-2");
    return decode(legacyEncoding(bytes));
  }
}

/**
 * The delimiter that gives the most consistent and widest table wins; "" means plain lines.
 * Commas are common inside values, so another delimiter seen as often beats them.
 */
function detectDelimiter(text: string): string {
  const head = text.slice(0, 64 * 1024);
  let best = { delimiter: "", score: 0, count: 0 };
  let comma = best;
  for (const delimiter of [";", "\t", "|", ","]) {
    const widths = new Map<number, number>();
    for (const row of parseDelimited(head, delimiter, 200)) {
      if (row.length > 1) widths.set(row.length, (widths.get(row.length) ?? 0) + 1);
    }
    for (const [width, count] of widths) {
      const candidate = { delimiter, score: count * (width - 1), count };
      if (delimiter === ",") {
        if (candidate.score > comma.score) comma = candidate;
      } else if (width > 2 && candidate.score > best.score) best = candidate;
    }
  }
  if (best.score > 0 && best.count >= comma.count * 0.8) return best.delimiter;
  // Two-column tables, and files where no other delimiter is regular.
  let winner = comma;
  for (const delimiter of [";", "\t", "|"]) {
    const pairs = parseDelimited(head, delimiter, 200).filter((row) => row.length === 2).length;
    if (pairs > winner.score) winner = { delimiter, score: pairs, count: pairs };
  }
  return winner.score >= best.score ? winner.delimiter : best.delimiter;
}

const MARKUP = /^\s*(?:<!--[\s\S]{0,2000}?-->\s*)*<(\?xml|!doctype|html|head|body|meta|style|table)/i;

/** HTML tables and Excel 2003 XML, both often saved as ".xls" by banks. */
function extractMarkup(bytes: Uint8Array, text: string): Omit<ExtractedFile, "name"> {
  if (text.includes("urn:schemas-microsoft-com:office:spreadsheet") && /<(\w+:)?Workbook[\s>]/.test(text)) {
    return readWorkbook(bytes, "xls");
  }
  const declared = /charset=["']?([\w-]+)/i.exec(text.slice(0, 4096))?.[1];
  let decoded = text;
  if (declared && !/^utf/i.test(declared)) {
    try {
      decoded = new TextDecoder(declared).decode(bytes);
    } catch {
      // Unknown label: keep the guess.
    }
  }
  const rows = htmlRows(decoded);
  if (rows === null) throw new ExtractError("unsupported_type");
  return { format: "xls", rows, text: rows.map((row) => row.join("\t")).join("\n") };
}

export function extractText(bytes: Uint8Array): Omit<ExtractedFile, "name"> {
  let text = decodeText(bytes).replace(/^\uFEFF/, "");
  const controls = text.slice(0, 64 * 1024).match(/[\x00-\x08\x0E-\x1F]/g)?.length ?? 0;
  if (text.includes("\0") || controls > 8) throw new ExtractError("unsupported_type");
  if (MARKUP.test(text)) return extractMarkup(bytes, text);

  const hint = /^sep=(.)\r?\n/i.exec(text);
  if (hint) text = text.slice(hint[0].length);
  const delimiter = hint?.[1] ?? detectDelimiter(text);
  const lines = delimiter
    ? parseDelimited(text, delimiter, LIMITS.rows * 2)
    : text.split(/\r\n|\r|\n/, LIMITS.rows * 2).map((line) => [line]);
  // Parsing stopped at the cap: refuse rather than silently drop the rest.
  if (lines.length >= LIMITS.rows * 2) throw new ExtractError("too_many_rows");
  const rows = lines.filter((row) => row.some((cell) => cell.trim() !== ""));
  const format = delimiter === "\t" ? "tsv" : delimiter ? "csv" : "txt";
  return { format, rows, text };
}
