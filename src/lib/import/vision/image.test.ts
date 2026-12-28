import { describe, expect, it } from "vitest";
import { buildJpeg, buildPng } from "./fixtures";
import { isHeic, readPictureHeader, withoutMetadata } from "./image";
import { pictureOf, scanOf } from "./read";

const webp = (width: number, height: number): Uint8Array => {
  const bytes = Buffer.alloc(30);
  bytes.write("RIFF", 0);
  bytes.write("WEBPVP8X", 8);
  bytes.writeUIntLE(width - 1, 24, 3);
  bytes.writeUIntLE(height - 1, 27, 3);
  return new Uint8Array(bytes);
};

describe("picture headers", () => {
  it("reads type, size and camera rotation by content", () => {
    expect(readPictureHeader(buildPng(40, 80))).toMatchObject({ mediaType: "image/png", width: 40, height: 80 });
    expect(readPictureHeader(webp(1000, 1500))).toMatchObject({ mediaType: "image/webp", width: 1000, height: 1500 });
    expect(readPictureHeader(buildJpeg(4032, 3024, 6))).toEqual({ mediaType: "image/jpeg", width: 4032, height: 3024, rotation: 90 });
    expect(readPictureHeader(new TextEncoder().encode("Date;Amount\n"))).toBeNull();
  });

  it("removes camera data and comments from a JPEG, keeping the rest", () => {
    const clean = withoutMetadata(buildJpeg(100, 200, 8));
    const text = Buffer.from(clean).toString("latin1");
    expect(text).not.toContain("Exif");
    expect(text).not.toContain("taken at home");
    expect(readPictureHeader(clean)).toMatchObject({ width: 100, height: 200, rotation: 0 });
  });

  it("refuses what the model cannot read", () => {
    const heic = new Uint8Array(Buffer.from("\0\0\0\x18ftypheic\0\0\0\0", "latin1"));
    expect(isHeic(heic)).toBe(true);
    expect(() => pictureOf(heic)).toThrow(expect.objectContaining({ code: "heic" }));
    expect(() => pictureOf(buildPng(400, 1500))).toThrow(expect.objectContaining({ code: "image_too_long" }));
    expect(() => pictureOf(buildJpeg(9000, 6000))).toThrow(expect.objectContaining({ code: "image_too_big" }));
    expect(() => scanOf(new Uint8Array(), 11)).toThrow(expect.objectContaining({ code: "too_many_scan_pages" }));
    // A phone screenshot is fine.
    expect(pictureOf(buildPng(1170, 2532))?.mediaType).toBe("image/png");
  });
});
