/** Stored uploads: extraction, fingerprint, quota and expiry. */
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import path from "node:path";
import { dataDir, openUserDb, transaction, USER_ID_PATTERN } from "@/lib/db";
import { PICTURE_CODE, pictureOf, readPicture, scanOf, type PictureReader, type PictureReading } from "@/lib/import/vision/read";
import { ExtractError, extractFile, fingerprint, sampleForAi, type ExtractedFile, type ExtractErrorCode } from "@/lib/import/extract";
import { DRAFT_TTL_MS, ImportError, SERVICE_LIMITS } from "./types";

export interface UploadInput {
  name: string;
  bytes: Uint8Array;
}

export interface UploadInfo {
  id: string;
  name: string;
  format: string;
  rowCount: number;
  /** A saved recipe reads this layout without any AI. */
  knownRecipe: boolean;
  /** Already read successfully and ready for a draft. */
  parsed: boolean;
  /** Rows of a picture that could not be read, and so are not in the file. */
  unread?: number;
}

export type UploadResult = ({ ok: true } & UploadInfo) | { ok: false; name: string; error: ExtractErrorCode | "quota" };

export interface StoredUpload {
  id: string;
  fingerprint: string;
  file: ExtractedFile;
  code: string | null;
  statement: string | null;
}

/** Removes expired uploads and abandoned drafts of one user. Cheap, called on every access. */
export const cleanupExpired = (userId: string, now = Date.now()): void => {
  const db = openUserDb(userId);
  db.prepare("DELETE FROM uploads WHERE expires_at <= ?").run(now);
  db.prepare("DELETE FROM import_drafts WHERE status = 'draft' AND updated_at <= ?").run(now - DRAFT_TTL_MS);
};

const SWEEP_MS = 60 * 60 * 1000;
let sweptAt = 0;

/** For users who never come back: once an hour, expire the files of every user database, one at a time. */
export const sweepExpired = (now = Date.now()): void => {
  if (now - sweptAt < SWEEP_MS) return;
  sweptAt = now;
  let names: string[];
  try {
    names = readdirSync(path.join(dataDir(), "users"));
  } catch {
    return;
  }
  for (const name of names) {
    const userId = name.replace(/\.db$/, "");
    if (!name.endsWith(".db") || !USER_ID_PATTERN.test(userId)) continue;
    try {
      cleanupExpired(userId, now);
    } catch {
      // A deleted or damaged database must not stop the others.
    }
  }
};

const displayName = (name: string): string =>
  name.split(/[\\/]/).at(-1)!.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 120) || "file";

const usage = (userId: string): { files: number; chars: number } =>
  openUserDb(userId)
    .prepare("SELECT COUNT(*) AS files, COALESCE(SUM(length(rows) + length(text)), 0) AS chars FROM uploads")
    .get() as { files: number; chars: number };

interface Extracted {
  file: ExtractedFile;
  /** Set when the file is a picture or a scan: the model has read the rows already. */
  picture?: PictureReading;
}

const extract = async (reader: PictureReader, name: string, bytes: Uint8Array): Promise<Extracted> => {
  let source = pictureOf(bytes);
  if (!source) {
    try {
      return { file: await extractFile(name, bytes) };
    } catch (error) {
      if (!(error instanceof ExtractError) || error.code !== "scanned_pdf") throw error;
      source = scanOf(bytes, error.pages ?? 1);
    }
  }
  const picture = await readPicture(reader, name, source);
  return { file: picture.file, picture };
};

/**
 * Extracts and stores each file on its own: one bad file does not fail the others. A picture is read by
 * the model here and only its rows are stored, never the picture.
 */
export const saveUploads = async (
  userId: string,
  files: readonly UploadInput[],
  options: Omit<PictureReader, "userId"> = {}
): Promise<UploadResult[]> => {
  if (files.length > SERVICE_LIMITS.filesPerRequest) throw new ImportError("too_large");
  cleanupExpired(userId);
  const results: UploadResult[] = [];
  for (const input of files) {
    const name = displayName(input.name);
    if (usage(userId).files >= SERVICE_LIMITS.uploads) {
      results.push({ ok: false, name, error: "quota" });
      continue;
    }
    let extracted: Extracted;
    try {
      extracted = await extract({ ...options, userId }, name, input.bytes);
    } catch (error) {
      results.push({ ok: false, name, error: error instanceof ExtractError ? error.code : "corrupt" });
      continue;
    }
    const { file, picture } = extracted;
    const rows = JSON.stringify(file.rows);
    // No layout to remember: every picture is read anew.
    const print = picture ? "" : fingerprint(file);
    const rowCount = picture ? picture.statement.transactions.length : sampleForAi(file).rowCount;
    const code = picture ? PICTURE_CODE : null;
    const statement = picture
      ? JSON.stringify({ ...picture.statement, picture: { unread: picture.unread, warnings: picture.warnings } })
      : null;
    const id = randomUUID();
    const db = openUserDb(userId);
    const stored = transaction(db, () => {
      const used = usage(userId);
      const full =
        used.files >= SERVICE_LIMITS.uploads ||
        used.chars + rows.length + file.text.length + (statement?.length ?? 0) > SERVICE_LIMITS.uploadChars;
      if (full) return false;
      const now = Date.now();
      db.prepare(
        `INSERT INTO uploads (id, name, format, rows, text, fingerprint, row_count, code, statement, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, name, file.format, rows, file.text, print, rowCount, code, statement, now, now + DRAFT_TTL_MS);
      return true;
    });
    if (!stored) results.push({ ok: false, name, error: "quota" });
    else results.push({ ok: true, ...uploadInfo(userId, id) });
  }
  return results;
};

const INFO_SQL = `SELECT id, name, format, row_count AS rowCount, statement IS NOT NULL AS parsed,
  json_extract(statement, '$.picture.unread') AS unread,
  EXISTS(SELECT 1 FROM recipes r WHERE r.fingerprint = uploads.fingerprint) AS knownRecipe FROM uploads`;

const toInfo = (row: Record<string, unknown>): UploadInfo => ({
  id: String(row.id),
  name: String(row.name),
  format: String(row.format),
  rowCount: Number(row.rowCount),
  knownRecipe: Boolean(row.knownRecipe),
  parsed: Boolean(row.parsed),
  ...(row.unread ? { unread: Number(row.unread) } : {}),
});

const uploadInfo = (userId: string, id: string): UploadInfo =>
  toInfo(openUserDb(userId).prepare(`${INFO_SQL} WHERE id = ?`).get(id) as Record<string, unknown>);

export const listUploads = (userId: string): UploadInfo[] => {
  cleanupExpired(userId);
  return (openUserDb(userId).prepare(`${INFO_SQL} ORDER BY created_at, rowid`).all() as Record<string, unknown>[]).map(toInfo);
};

export const loadUpload = (userId: string, uploadId: string): StoredUpload => {
  cleanupExpired(userId);
  const row = openUserDb(userId).prepare("SELECT * FROM uploads WHERE id = ?").get(uploadId) as
    | { id: string; name: string; format: ExtractedFile["format"]; rows: string; text: string; fingerprint: string; code: string | null; statement: string | null }
    | undefined;
  if (!row) throw new ImportError("not_found", { uploadId });
  return {
    id: row.id,
    fingerprint: row.fingerprint,
    code: row.code,
    statement: row.statement,
    file: { name: row.name, format: row.format, rows: JSON.parse(row.rows) as string[][], text: row.text },
  };
};

/** A parser can return far more than the file holds, so its result counts against the quota too. */
export const saveParsed = (userId: string, uploadId: string, code: string, statement: unknown): void => {
  const db = openUserDb(userId);
  const json = JSON.stringify(statement);
  const others = db
    .prepare("SELECT COALESCE(SUM(length(rows) + length(text) + COALESCE(length(statement), 0)), 0) AS n FROM uploads WHERE id != ?")
    .get(uploadId) as { n: number };
  if (others.n + json.length > SERVICE_LIMITS.storedChars) throw new ImportError("too_large");
  db.prepare("UPDATE uploads SET code = ?, statement = ? WHERE id = ?").run(code, json, uploadId);
};

/** The parser that worked for another waiting file of the same layout. */
export const siblingCode = (userId: string, fingerprint: string): string | undefined =>
  (
    openUserDb(userId)
      .prepare("SELECT code FROM uploads WHERE fingerprint = ? AND code IS NOT NULL ORDER BY rowid DESC LIMIT 1")
      .get(fingerprint) as { code: string } | undefined
  )?.code;

export const deleteUpload = (userId: string, uploadId: string): boolean =>
  openUserDb(userId).prepare("DELETE FROM uploads WHERE id = ?").run(uploadId).changes > 0;
