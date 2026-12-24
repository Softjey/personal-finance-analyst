import { afterEach, describe, expect, it, vi } from "vitest";
import { readReview } from "./api";

afterEach(() => vi.unstubAllGlobals());

const serve = (imports: object[]) => {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url);
    return Response.json(url === "/api/import/imports" ? { imports } : { rows: [] });
  });
  return asked;
};

describe("reading a review", () => {
  const open = { first: true, saved: false };

  it("does not request the draft of an import that was confirmed", async () => {
    const asked = serve([{ id: "d1", status: "confirmed" }]);
    expect(await readReview("d1", {}, open)).toEqual({ ended: { id: "d1", status: "confirmed" } });
    expect(asked).toEqual(["/api/import/imports"]);
    await readReview("d2", {}, open);
    expect(asked.at(-1)).toBe("/api/import/drafts/d2?");
  });

  it("only checks the history once the screen shows the saved result", async () => {
    const asked = serve([]);
    expect(await readReview("d1", {}, { first: false, saved: true })).toBeNull();
    expect(asked).toEqual(["/api/import/imports"]);
  });
});
