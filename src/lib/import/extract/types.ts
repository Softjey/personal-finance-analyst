export type FileFormat = "csv" | "tsv" | "txt" | "xls" | "xlsx" | "pdf";

export interface ExtractedFile {
  name: string;
  format: FileFormat;
  rows: string[][];
  text: string;
}

export const LIMITS = {
  fileBytes: 10 * 1024 * 1024,
  unzippedBytes: 50 * 1024 * 1024,
  zipEntries: 2000,
  rows: 50_000,
  columns: 200,
  textChars: 20_000_000,
  pdfPages: 200,
  pdfItems: 500_000,
  pdfMs: 30_000,
} as const;

export type ExtractErrorCode =
  | "unsupported_type"
  | "too_big"
  | "encrypted"
  | "scanned_pdf"
  | "empty"
  | "too_many_rows"
  | "too_many_pages"
  | "zip_bomb"
  | "corrupt"
  | "timeout";

export class ExtractError extends Error {
  constructor(readonly code: ExtractErrorCode) {
    super(code);
    this.name = "ExtractError";
  }
}
