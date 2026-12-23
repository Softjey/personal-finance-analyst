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
} as const;

/** Per extraction, enforced from outside the worker thread. Mutable for tests. */
export const workerLimits = {
  timeoutMs: 30_000,
  heapMb: 512,
  /** Growth of the whole process: buffers and inflated streams live outside the JS heap. */
  memoryGrowthBytes: 768 * 1024 * 1024,
  concurrency: 2,
  maxQueue: 20,
  queueTimeoutMs: 30_000,
};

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
  | "timeout"
  | "busy";

export class ExtractError extends Error {
  readonly code: ExtractErrorCode;
  constructor(code: ExtractErrorCode) {
    super(code);
    this.code = code;
    this.name = "ExtractError";
  }
}
