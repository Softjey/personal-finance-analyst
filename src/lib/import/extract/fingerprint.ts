import { createHash } from "node:crypto";
import { filled, findHeader, isAmount, isDataRow, isDate } from "./table";
import type { ExtractedFile } from "./types";

const normalize = (cell: string) =>
  cell.normalize("NFKC").toLowerCase().replace(/\d+/g, "0").replace(/\s+/g, " ").trim();

const kind = (cell: string) => (isDate(cell) ? "date" : isAmount(cell) ? "number" : "text");

function mostCommon(values: string[]): string {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? "";
}

/**
 * Shape of a file without a header row. Which optional columns are filled differs from month to month, so only
 * the width and the date columns count; for plain lines, the kinds of the first and last token.
 */
function headerless(rows: string[][]): string {
  const dated = rows.filter(isDataRow);
  return mostCommon(
    (dated.length > 0 ? dated : rows).map((row) => {
      if (row.length > 1) return `${row.length}:${row.flatMap((cell, i) => (isDate(cell) ? [i] : [])).join()}`;
      const tokens = filled(row[0]?.split(/\s+/) ?? []);
      return `line:${kind(tokens[0] ?? "")},${kind(tokens.at(-1) ?? "")}`;
    }),
  );
}

/** Same bank and layout give the same hash, whatever the values. */
export function fingerprint(file: ExtractedFile): string {
  const header = findHeader(file.rows);
  const structure = header < 0 ? ["shape", headerless(file.rows)] : ["header", filled(file.rows[header]).map(normalize)];
  return createHash("sha256").update(JSON.stringify([2, file.format, ...structure])).digest("hex");
}
