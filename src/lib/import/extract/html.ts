import { ExtractError, LIMITS } from "./types.ts";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };
const BLOCKS = new Set(["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "li", "caption"]);

const decodeEntities = (text: string) =>
  text.replace(/&(#x?[\da-f]{1,7}|[a-z]{2,8});/gi, (match, name: string) => {
    if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? match;
    const code = name[1]?.toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });

const span = (attributes: string, name: "colspan" | "rowspan", max: number) => {
  const value = Number(new RegExp(`${name}\\s*=\\s*["']?(\\d{1,4})`, "i").exec(attributes)?.[1] ?? 1);
  return Math.min(Math.max(value, 1), max);
};

/**
 * Text of the table cells, in one linear pass; nothing is executed or fetched. Text outside tables becomes
 * one-cell rows. Returns null when there is no table.
 */
export function htmlRows(html: string): string[][] | null {
  const rows: string[][] = [];
  let row: string[] = [];
  let text = "";
  let cell: { colspan: number; rowspan: number } | null = null;
  /** Columns still covered by a rowspan from above: column -> rows left. */
  const covered = new Map<number, number>();
  let tables = 0;
  let chars = 0;

  const take = () => {
    const value = decodeEntities(text).replace(/[ \t\r\n]+/g, " ").replace(/^ | $/g, "");
    text = "";
    chars += value.length;
    if (chars > LIMITS.textChars) throw new ExtractError("too_big");
    return value;
  };
  const skipCovered = () => {
    while (covered.has(row.length)) {
      const column = row.length;
      const left = covered.get(column)! - 1;
      if (left > 0) covered.set(column, left);
      else covered.delete(column);
      row.push("");
    }
  };
  const endCell = () => {
    if (!cell) return;
    skipCovered();
    const value = take();
    for (let i = 0; i < cell.colspan; i++) {
      if (cell.rowspan > 1) covered.set(row.length, cell.rowspan - 1);
      row.push(i === 0 ? value : "");
    }
    if (row.length > LIMITS.columns) throw new ExtractError("too_big");
    cell = null;
  };
  const endRow = () => {
    endCell();
    if (row.length > 0) skipCovered();
    else {
      const loose = take();
      if (loose) row.push(loose);
    }
    if (row.some((value) => value !== "")) rows.push(row);
    if (rows.length > LIMITS.rows) throw new ExtractError("too_many_rows");
    row = [];
  };

  let at = 0;
  while (at < html.length) {
    const open = html.indexOf("<", at);
    if (open < 0) {
      text += html.slice(at);
      break;
    }
    text += html.slice(at, open);
    if (html.startsWith("<!--", open)) {
      const end = html.indexOf("-->", open + 4);
      at = end < 0 ? html.length : end + 3;
      continue;
    }
    const close = html.indexOf(">", open);
    if (close < 0) break;
    const tag = /^<(\/?)([a-z][\w:-]*)/i.exec(html.slice(open, open + 40));
    if (!tag) {
      // A bare "<" in text.
      text += "<";
      at = open + 1;
      continue;
    }
    at = close + 1;
    const closing = tag[1] === "/";
    const name = tag[2].toLowerCase();
    if (!closing && (name === "script" || name === "style" || name === "title")) {
      const end = new RegExp(`</${name}`, "gi");
      end.lastIndex = at;
      const found = end.exec(html);
      at = found ? found.index : html.length;
    } else if (name === "td" || name === "th") {
      endCell();
      if (!closing) {
        const attributes = html.slice(open, close);
        take();
        cell = { colspan: span(attributes, "colspan", LIMITS.columns), rowspan: span(attributes, "rowspan", 1000) };
      }
    } else if (name === "tr" || name === "table") {
      endRow();
      if (name === "table" && !closing) {
        tables++;
        covered.clear();
      }
    } else if (name === "br") text += " ";
    else if (BLOCKS.has(name)) {
      if (cell) text += " ";
      else endRow();
    }
  }
  endRow();
  return tables > 0 ? rows : null;
}
