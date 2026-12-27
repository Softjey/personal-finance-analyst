/**
 * What the server needs to know about a picture without decoding it: its real type, size and rotation.
 * There is deliberately no image library here (see `images` in next.config.ts).
 */
export type PictureType = "image/jpeg" | "image/png" | "image/webp";

export interface Picture {
  mediaType: PictureType;
  width: number;
  height: number;
  /** Degrees clockwise the stored pixels need to stand upright, as a camera noted it. */
  rotation: 0 | 90 | 180 | 270;
}

const ascii = (bytes: Uint8Array, at: number, length: number): string =>
  String.fromCharCode(...bytes.subarray(at, at + length));

const view = (bytes: Uint8Array): DataView => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** iPhone's own format, which the model cannot read. */
export const isHeic = (bytes: Uint8Array): boolean =>
  ascii(bytes, 4, 4) === "ftyp" && /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1|avif)/.test(ascii(bytes, 8, 4));

interface Segment {
  marker: number;
  start: number;
  end: number;
}

/** The header segments of a JPEG, up to the start of the picture data. */
const segments = (bytes: Uint8Array): Segment[] => {
  const found: Segment[] = [];
  let at = 2;
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1];
    if (marker === 0xff) {
      at++;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) break;
    const end = at + 2 + ((bytes[at + 2] << 8) | bytes[at + 3]);
    if (end > bytes.length || end < at + 4) break;
    found.push({ marker, start: at, end });
    at = end;
  }
  return found;
};

const ROTATIONS: Record<number, Picture["rotation"]> = { 3: 180, 4: 180, 5: 90, 6: 90, 7: 270, 8: 270 };

const exifRotation = (bytes: Uint8Array, { start, end }: Segment): Picture["rotation"] => {
  const tiff = start + 10;
  if (ascii(bytes, start + 4, 4) !== "Exif" || tiff + 8 > end) return 0;
  const little = ascii(bytes, tiff, 2) === "II";
  const data = view(bytes);
  const ifd = tiff + data.getUint32(tiff + 4, little);
  if (ifd + 2 > end) return 0;
  const count = data.getUint16(ifd, little);
  for (let i = 0, entry = ifd + 2; i < count && entry + 12 <= end; i++, entry += 12) {
    if (data.getUint16(entry, little) === 0x0112) return ROTATIONS[data.getUint16(entry + 8, little)] ?? 0;
  }
  return 0;
};

const jpeg = (bytes: Uint8Array): Picture | null => {
  let rotation: Picture["rotation"] = 0;
  for (const segment of segments(bytes)) {
    const { marker, start, end } = segment;
    if (marker === 0xe1) rotation ||= exifRotation(bytes, segment);
    // Start of frame, leaving out the three markers of that range that are tables.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && start + 9 <= end) {
      const data = view(bytes);
      return { mediaType: "image/jpeg", height: data.getUint16(start + 5), width: data.getUint16(start + 7), rotation };
    }
  }
  return null;
};

const png = (bytes: Uint8Array): Picture | null =>
  bytes.length < 24 || ascii(bytes, 12, 4) !== "IHDR"
    ? null
    : { mediaType: "image/png", width: view(bytes).getUint32(16), height: view(bytes).getUint32(20), rotation: 0 };

const webp = (bytes: Uint8Array): Picture | null => {
  if (bytes.length < 30) return null;
  const data = view(bytes);
  const chunk = ascii(bytes, 12, 4);
  const uint24 = (at: number) => bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16);
  const size = (width: number, height: number): Picture => ({ mediaType: "image/webp", width, height, rotation: 0 });
  if (chunk === "VP8X") return size(uint24(24) + 1, uint24(27) + 1);
  if (chunk === "VP8 ") return size(data.getUint16(26, true) & 0x3fff, data.getUint16(28, true) & 0x3fff);
  if (chunk !== "VP8L") return null;
  const bits = data.getUint32(21, true);
  return size((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
};

/** By content, never by name. */
export const readPictureHeader = (bytes: Uint8Array): Picture | null => {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return jpeg(bytes);
  if (ascii(bytes, 1, 3) === "PNG" && bytes[0] === 0x89) return png(bytes);
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return webp(bytes);
  return null;
};

/** A photo carries where and with what it was taken; none of that belongs at the AI provider. */
export const withoutMetadata = (bytes: Uint8Array): Uint8Array => {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;
  // APP1 (EXIF, XMP), APP13 (IPTC) and comments.
  const dropped = segments(bytes).filter(({ marker }) => marker === 0xe1 || marker === 0xed || marker === 0xfe);
  const kept: Uint8Array[] = [];
  let at = 0;
  for (const { start, end } of dropped) {
    kept.push(bytes.subarray(at, start));
    at = end;
  }
  kept.push(bytes.subarray(at));
  return new Uint8Array(Buffer.concat(kept));
};
