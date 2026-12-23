/** A quoted field longer than this is taken to be a stray quote. */
const MAX_QUOTED = 32 * 1024;

/**
 * The end of the quoted field opened at `open`: the index of its closing quote, or -1 when the quote is stray.
 * Bank exports often leave quotes unescaped, so only a quote before a delimiter or a line end closes a field.
 */
function closingQuote(text: string, open: number, delimiter: string): number {
  const boundary = (char: string | undefined) =>
    char === undefined || char === delimiter || char === "\n" || char === "\r";
  const end = Math.min(text.length, open + MAX_QUOTED);
  let multiline = false;
  /** An unescaped quote is open inside the field. */
  let nested = false;
  let from = open + 1;
  for (let at = text.indexOf('"', from); at >= 0 && at < end; at = text.indexOf('"', from)) {
    multiline ||= /[\r\n]/.test(text.slice(from, at));
    let run = at + 1;
    while (text[run] === '"') run++;
    const quotes = run - at;
    if (boundary(text[run])) {
      // An even run is escaped quotes, unless it also closes an unescaped one: `"ACME "X"";`.
      if (quotes % 2 === 1 || nested) return run - 1;
    } else if (multiline && boundary(text[at - 1])) {
      // A new quoted field starts on a later line: the first quote never closed.
      return -1;
    } else if (quotes % 2 === 1) nested = !nested;
    from = run;
  }
  return -1;
}

/** Delimited text to rows, tolerant of stray quotes and mixed line endings. */
export function parseDelimited(text: string, delimiter: string, maxRows: number): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let at = 0;
  while (at <= text.length && rows.length < maxRows) {
    let value = "";
    const close = text[at] === '"' ? closingQuote(text, at, delimiter) : -1;
    if (close >= 0) {
      value = text.slice(at + 1, close).replaceAll('""', '"');
      at = close + 1;
    }
    let end = at;
    while (end < text.length && text[end] !== delimiter && text[end] !== "\n" && text[end] !== "\r") end++;
    row.push(value + text.slice(at, end));
    if (text[end] !== delimiter) {
      rows.push(row);
      row = [];
      if (text[end] === "\r" && text[end + 1] === "\n") end++;
      if (end + 1 >= text.length) break;
    }
    at = end + 1;
  }
  return rows;
}
