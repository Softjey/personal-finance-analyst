import { createHash } from "node:crypto";
import { filled, findHeader, isAmount, isDataRow, isDate } from "./table";
import type { ExtractedFile } from "./types";

const normalize = (cell: string) =>
  cell.normalize("NFKC").toLowerCase().replace(/\d+/g, "0").replace(/\s+/g, " ").trim();

const kind = (cell: string) => (isDate(cell) ? "date" : isAmount(cell) ? "number" : cell.trim() ? "text" : "");

function mostCommon(values: string[]): string {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? "";
}

/** Shape of a file without a header row: the usual column kinds, or token kinds for plain lines. */
function headerless(rows: string[][]): string {
  const data = rows.filter(isDataRow);
  return mostCommon(
    (data.length > 0 ? data : rows).map((row) =>
      row.length > 1
        ? row.map(kind).join(",")
        : filled(row[0]?.split(/\s+/) ?? [])
            .map(kind)
            .filter((value, i, all) => value !== "text" || all[i - 1] !== "text")
            .join(","),
    ),
  );
}

/** Same bank and layout give the same hash, whatever the values. */
export function fingerprint(file: ExtractedFile): string {
  const header = findHeader(file.rows);
  const structure = header < 0 ? ["shape", headerless(file.rows)] : ["header", filled(file.rows[header]).map(normalize)];
  return createHash("sha256").update(JSON.stringify([1, file.format, ...structure])).digest("hex");
}
