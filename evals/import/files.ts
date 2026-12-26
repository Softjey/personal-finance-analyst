/** Writing statement files as banks do: encodings, delimiters, number and date styles, XLS, PDF. */
import * as XLSX from "xlsx";

export type Encoding = "utf8" | "utf8bom" | "utf16le" | "windows-1250" | "windows-1251" | "windows-1252";

export const encode = (text: string, encoding: Encoding = "utf8"): Uint8Array => {
  if (encoding === "utf8") return new TextEncoder().encode(text);
  if (encoding === "utf8bom") return new TextEncoder().encode(`\uFEFF${text}`);
  if (encoding === "utf16le") return new Uint8Array(Buffer.from(`\uFEFF${text}`, "utf16le"));
  const decoder = new TextDecoder(encoding);
  const table = new Map<string, number>();
  for (let byte = 0; byte < 256; byte += 1) table.set(decoder.decode(new Uint8Array([byte])), byte);
  return Uint8Array.from([...text], (char) => {
    const byte = table.get(char);
    if (byte === undefined) throw new Error(`${char} does not exist in ${encoding}`);
    return byte;
  });
};

export type DateStyle = "iso" | "dmy." | "dmy-" | "dmy/" | "mdy/" | "dmy.2" | "ymd" | "d MMM yyyy" | "dd MMM yy";

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const date = (iso: string, style: DateStyle = "iso"): string => {
  const [y, m, d] = iso.split("-");
  const name = SHORT_MONTHS[Number(m) - 1];
  return {
    iso: iso,
    "dmy.": `${d}.${m}.${y}`,
    "dmy-": `${d}-${m}-${y}`,
    "dmy/": `${d}/${m}/${y}`,
    "mdy/": `${m}/${d}/${y}`,
    "dmy.2": `${d}.${m}.${y.slice(2)}`,
    ymd: `${y}${m}${d}`,
    "d MMM yyyy": `${Number(d)} ${name} ${y}`,
    "dd MMM yy": `${d} ${name} ${y.slice(2)}`,
  }[style];
};

export interface NumberStyle {
  decimal?: "." | ",";
  thousands?: "" | "," | "." | " " | "\u00a0";
  plus?: boolean;
}

export const number = (value: number, { decimal = ".", thousands = "", plus = false }: NumberStyle = {}): string => {
  const [whole, cents] = Math.abs(value).toFixed(2).split(".");
  const grouped = thousands ? whole.replace(/\B(?=(\d{3})+$)/g, thousands) : whole;
  return `${value < 0 ? "-" : plus && value > 0 ? "+" : ""}${grouped}${decimal}${cents}`;
};

export const csv = (rows: string[][], delimiter = ",", quote: "needed" | "all" | "never" = "needed", newline = "\r\n"): string =>
  rows
    .map((row) =>
      row
        .map((cell) => {
          const needed = cell.includes(delimiter) || cell.includes('"') || cell.includes("\n");
          return quote === "all" || (quote === "needed" && needed) ? `"${cell.replaceAll('"', '""')}"` : cell;
        })
        .join(delimiter)
    )
    .join(newline) + newline;

export const workbook = (sheets: [string, unknown[][]][], type: "xlsx" | "biff8" = "xlsx"): Uint8Array => {
  const book = XLSX.utils.book_new();
  for (const [name, rows] of sheets) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows, { cellDates: true, UTC: true }), name);
  return new Uint8Array(XLSX.write(book, { type: "array", bookType: type, compression: true }));
};

/** An HTML table saved with an .xls name, as several banks do. */
export const htmlTable = (title: string, rows: string[][]): string => {
  const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
  return `<html><head><meta charset="utf-8"><title>${escape(title)}</title></head><body><table border="1">\n${rows
    .map((row) => `<tr>${row.map((cell) => `<td>${escape(cell)}</td>`).join("")}</tr>`)
    .join("\n")}\n</table></body></html>\n`;
};

/** A PDF with a text layer: each line is a list of [x, text] on its own baseline. ASCII only. */
export const pdf = (pages: [number, string][][][]): Uint8Array => {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body);
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add("");
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const kids = pages.map((lines) => {
    const content = lines
      .flatMap((line, row) => line.map(([x, text]) => `BT /F1 9 Tf ${x} ${800 - row * 16} Td (${text.replace(/[\\()]/g, "\\$&")}) Tj ET`))
      .join("\n");
    const stream = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    return add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${stream} 0 R >>`);
  });
  objects[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((id) => `${id} 0 R`).join(" ")}] >>`;
  let out = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
};
