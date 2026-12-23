import { crc32, inflateRawSync } from "node:zlib";
import { ExtractError, LIMITS } from "./types.ts";

interface Entry {
  name: Buffer;
  data: Buffer;
}

/** Inflates every entry under a hard budget, so declared sizes are never trusted. */
export function readZip(bytes: Uint8Array): Entry[] {
  const zip = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new ExtractError("corrupt");
  const count = zip.readUInt16LE(end + 10);
  if (count > LIMITS.zipEntries) throw new ExtractError("zip_bomb");

  const entries: Entry[] = [];
  let budget: number = LIMITS.unzippedBytes;
  let at = zip.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new ExtractError("corrupt");
    if (zip.readUInt16LE(at + 8) & 1) throw new ExtractError("encrypted");
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.subarray(at + 46, at + 46 + nameLength);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    let data = zip.subarray(start, start + size);
    if (method === 8) {
      try {
        data = inflateRawSync(data, { maxOutputLength: budget + 1 });
      } catch (error) {
        const tooLarge = (error as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE";
        throw new ExtractError(tooLarge ? "zip_bomb" : "corrupt");
      }
    } else if (method !== 0) {
      throw new ExtractError("unsupported_type");
    }
    budget -= data.length;
    if (budget < 0) throw new ExtractError("zip_bomb");
    entries.push({ name, data });
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return entries;
}

/** Uncompressed zip of verified entries: the spreadsheet parser sees exactly what was measured. */
export function writeStoredZip(entries: Entry[]): Buffer {
  const files: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(data.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from("PK\x03\x04"), common, name, data]);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    common.copy(central, 6);
    central.writeUInt32LE(offset, 42);
    files.push(local);
    directory.push(central, name);
    offset += local.length;
  }
  const size = directory.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...files, ...directory, end]);
}
