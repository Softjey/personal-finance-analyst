import { inflateSync } from "node:zlib";
import { getDocumentProxy } from "unpdf";
import { ExtractError, LIMITS, type ExtractedFile } from "./types.ts";

interface Cell {
  text: string;
  x0: number;
  x1: number;
}
interface Item extends Cell {
  y: number;
  height: number;
}
type Interval = [number, number];

/** Rejects plain Flate streams that would expand past the budget, before pdf.js inflates them. */
function checkStreams(bytes: Uint8Array) {
  const pdf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let budget: number = LIMITS.unzippedBytes;
  for (let at = pdf.indexOf("stream"); at >= 0; at = pdf.indexOf("stream", at + 6)) {
    let start = at + 6;
    if (pdf[start] === 0x0d) start++;
    if (pdf[start] !== 0x0a) continue;
    start++;
    const end = pdf.indexOf("endstream", start);
    if (end < 0) break;
    try {
      budget -= inflateSync(pdf.subarray(start, end), { maxOutputLength: budget + 1 }).length;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE") throw new ExtractError("zip_bomb");
    }
    if (budget < 0) throw new ExtractError("zip_bomb");
    at = end;
  }
}

/** Items on one baseline become a line; items closer than a wide space become one cell. */
function toLines(items: Item[]): Cell[][] {
  items.sort((a, b) => a.y - b.y || a.x0 - b.x0);
  const lines: Item[][] = [];
  for (const item of items) {
    const line = lines.at(-1);
    if (line && item.y - line[0].y < Math.max(2, item.height * 0.5)) line.push(item);
    else lines.push([item]);
  }
  return lines.map((line) => {
    const cells: Cell[] = [];
    for (const item of line.sort((a, b) => a.x0 - b.x0)) {
      const last = cells.at(-1);
      const gap = last ? item.x0 - last.x1 : Infinity;
      if (last && gap < item.height * 0.8) {
        last.text += (gap > item.height * 0.15 ? " " : "") + item.text;
        last.x1 = Math.max(last.x1, item.x1);
      } else cells.push({ text: item.text, x0: item.x0, x1: item.x1 });
    }
    return cells;
  });
}

/** Column spans, learned from the lines that look like the table (the widest ones). */
function findColumns(lines: Cell[][]): Interval[] {
  const widest = lines.reduce((max, line) => Math.max(max, line.length), 0);
  const spans = lines
    .filter((line) => line.length >= Math.max(3, widest * 0.6))
    .flatMap((line) => line.map(({ x0, x1 }): Interval => [x0, x1]))
    // Narrow first: one long description must not glue neighbouring columns together.
    .sort((a, b) => a[1] - a[0] - (b[1] - b[0]));
  const columns: Interval[] = [];
  for (const [x0, x1] of spans) {
    const hits = columns.filter(([left, right]) => x0 <= right && x1 >= left);
    if (hits.length === 0) columns.push([x0, x1]);
    else if (hits.length === 1) {
      hits[0][0] = Math.min(hits[0][0], x0);
      hits[0][1] = Math.max(hits[0][1], x1);
    }
  }
  return columns.sort((a, b) => a[0] - b[0]);
}

/** The column the cell starts in, else the one it overlaps most; -1 if it touches none. */
function columnOf({ x0, x1 }: Cell, columns: Interval[]): number {
  const overlap = ([left, right]: Interval) => Math.min(x1, right) - Math.max(x0, left);
  let best = columns.findIndex(([left, right]) => x0 >= left - 1 && x0 < right);
  if (best >= 0) return best;
  columns.forEach((column, i) => {
    if (overlap(column) > 0 && (best < 0 || overlap(column) > overlap(columns[best]))) best = i;
  });
  return best;
}

/** Puts each cell under its column so empty cells stay empty; lines outside the table stay compact. */
function toRow(line: Cell[], columns: Interval[]): string[] {
  const row: string[] = [];
  for (const cell of line) {
    const column = columnOf(cell, columns);
    if (column < 0 || row[column] !== undefined) return line.map((c) => c.text);
    row[column] = cell.text;
  }
  return Array.from(row, (value) => value ?? "");
}

async function readLines(bytes: Uint8Array): Promise<{ lines: Cell[][]; pages: number }> {
  // pdf.js takes ownership of the buffer, hence the copy.
  const pdf = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 });
  try {
    if (pdf.numPages > LIMITS.pdfPages) throw new ExtractError("too_many_pages");
    const lines: Cell[][] = [];
    let count = 0;
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      const items: Item[] = [];
      for (const item of (await page.getTextContent()).items) {
        if (!("str" in item) || item.str.trim() === "") continue;
        const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
        items.push({ text: item.str.trim(), x0: x, x1: x + item.width, y, height: item.height || 10 });
      }
      count += items.length;
      if (count > LIMITS.pdfItems) throw new ExtractError("too_big");
      for (const line of toLines(items)) lines.push(line);
      page.cleanup();
    }
    return { lines, pages: pdf.numPages };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

export async function extractPdf(bytes: Uint8Array): Promise<Omit<ExtractedFile, "name">> {
  checkStreams(bytes);
  let read: Awaited<ReturnType<typeof readLines>>;
  try {
    read = await readLines(bytes);
  } catch (error) {
    if (error instanceof ExtractError) throw error;
    throw new ExtractError((error as Error).name === "PasswordException" ? "encrypted" : "corrupt");
  }
  const { lines, pages } = read;
  if (lines.flat().reduce((sum, cell) => sum + cell.text.length, 0) < 20) throw new ExtractError("scanned_pdf", pages);
  const columns = findColumns(lines);
  const rows = lines.map((line) => toRow(line, columns));
  return { format: "pdf", rows, text: rows.map((row) => row.join("\t")).join("\n") };
}
