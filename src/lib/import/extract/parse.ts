// The synchronous, unprotected parsing. Runs only inside worker.ts.
import { extractPdf } from "./pdf.ts";
import { extractCompound, extractZip } from "./spreadsheet.ts";
import { extractText } from "./text.ts";
import { ExtractError, LIMITS, type ExtractedFile } from "./types.ts";

const startsWith = (bytes: Uint8Array, magic: number[]) => magic.every((byte, i) => bytes[i] === byte);

/** Documents, pictures and archives: refused by name, since a text one would otherwise read as a table. */
const NOT_STATEMENTS = /\.(docx?|docm|dotx?|odt|rtf|pages|pptx?|odp|json|md|png|jpe?g|gif|webp|heic|svg|zip|rar|7z)$/i;

/** The type comes from the content; the name only rules out what is never a statement. */
export async function parseFile(name: string, bytes: Uint8Array): Promise<ExtractedFile> {
  const head = Buffer.from(bytes.subarray(0, 1024)).toString("latin1");
  if (NOT_STATEMENTS.test(name) || head.startsWith("{\\rtf")) throw new ExtractError("unsupported_type");
  const parsed = /^(\xEF\xBB\xBF)?\s*%PDF-/.test(head)
    ? await extractPdf(bytes)
    : startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])
      ? extractZip(bytes)
      : startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])
        ? extractCompound(bytes)
        : extractText(bytes);

  if (parsed.rows.length === 0) throw new ExtractError("empty");
  if (parsed.rows.length > LIMITS.rows) throw new ExtractError("too_many_rows");
  if (parsed.rows.some((row) => row.length > LIMITS.columns)) throw new ExtractError("too_big");
  return { name, ...parsed };
}
