import { afterEach, describe, expect, it, vi } from "vitest";
import { openDraft } from "./api";

afterEach(() => vi.unstubAllGlobals());

const serve = (imports: object[]) => {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url);
    return Response.json(url === "/api/import/imports" ? { imports } : { rows: [] });
  });
  return asked;
};

describe("opening a review", () => {
  it("does not request the draft of an import that was confirmed", async () => {
    const asked = serve([{ id: "d1", status: "confirmed" }]);
    expect(await openDraft("d1", {})).toEqual({ ended: { id: "d1", status: "confirmed" } });
    expect(asked).toEqual(["/api/import/imports"]);
    await openDraft("d2", {});
    expect(asked.at(-1)).toBe("/api/import/drafts/d2?");
  });
});
