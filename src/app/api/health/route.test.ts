import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { closeAll } from "@/lib/db";
import { useTempDataDir } from "@/test-utils";
import { GET } from "./route";

let cleanup: () => void;
beforeAll(() => {
  ({ cleanup } = useTempDataDir());
});
afterAll(() => cleanup());

describe("GET /api/health", () => {
  afterEach(() => vi.restoreAllMocks());

  it("answers ok when the database works", async () => {
    const response = GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("answers 503 without details when the database is broken", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    closeAll();
    const dir = process.env.DATA_DIR!;
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "app.db"), "this is not a database, and is long enough to be read as a header");

    const response = GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false });
  });
});
