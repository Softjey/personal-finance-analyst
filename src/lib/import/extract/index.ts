import { extractPdf } from "./pdf";
import { extractCompound, extractZip } from "./spreadsheet";
import { extractText } from "./text";
import { ExtractError, LIMITS, type ExtractedFile } from "./types";

export { fingerprint } from "./fingerprint";
export { sampleForAi, type AiSample } from "./mask";
export * from "./types";

const startsWith = (bytes: Uint8Array, magic: number[]) => magic.every((byte, i) => bytes[i] === byte);

/** Turns uploaded bytes into rows. The type comes from the content; the name is only carried along. */
export async function extractFile(name: string, bytes: Uint8Array): Promise<ExtractedFile> {
  if (bytes.length > LIMITS.fileBytes) throw new ExtractError("too_big");
  if (bytes.length === 0) throw new ExtractError("empty");

  const head = Buffer.from(bytes.subarray(0, 1024)).toString("latin1");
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
