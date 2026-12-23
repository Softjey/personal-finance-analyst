const MONTHS =
  "jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|sty|lut|kwi|maj|cze|lip|sie|wrz|paź|lis|gru|січ|лют|бер|кві|тра|чер|лип|сер|вер|жов|лис|гру|янв|фев|мар|апр|мая|июн|июл|авг|сен|окт|ноя|дек";

export const DATE_PATTERN = [
  // 20260131
  String.raw`(?<![\p{L}\d.,])(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?![\p{L}\d]|[.,]\d)`,
  String.raw`(?<!\d)\d{4}[-./]\d{1,2}[-./]\d{1,2}(?!\d)`,
  String.raw`(?<!\d)\d{1,2}[-./]\d{1,2}[-./](?:\d{4}|\d{2})(?!\d)`,
  String.raw`(?<!\d)\d{1,2}[ -](?:${MONTHS})\p{L}*\.?[ -]\d{4}(?!\d)`,
  String.raw`(?<!\p{L})(?:${MONTHS})\p{L}*\.? \d{1,2},? \d{4}(?!\d)`,
].join("|");

const DATE = new RegExp(DATE_PATTERN, "iu");
const AMOUNT =
  /^[+\-−(]?\s?(?:[$€£₴]|zł)?\s?[+\-−]?(?:\d{1,3}(?:[ \u00a0\u202f.,']\d{3})+|\d+)(?:[.,]\d+)?\)?\s?(?:[A-Z]{3}|zł|грн\.?|[$€£₴%])?$/;

// Length caps keep the patterns cheap on hostile cells.
export const isDate = (cell: string) => DATE.test(cell.slice(0, 300));
export const isAmount = (cell: string) => cell.length <= 40 && AMOUNT.test(cell.trim());
export const filled = (row: string[]) => row.filter((cell) => cell.trim() !== "");
export const isDataRow = (row: string[]) => row.some(isDate);

/**
 * The column header: the widest row made only of labels that has a dated row right after it.
 * Returns -1 for headerless files.
 */
export function findHeader(rows: string[][]): number {
  let best = { index: -1, width: 1 };
  rows.forEach((row, index) => {
    const cells = filled(row);
    if (cells.length <= best.width || cells.some((cell) => isDate(cell) || isAmount(cell))) return;
    if (rows.slice(index + 1, index + 8).some((next) => isDataRow(next))) best = { index, width: cells.length };
  });
  return best.index;
}
