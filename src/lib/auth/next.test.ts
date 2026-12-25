import { describe, expect, it } from "vitest";
import { safeNext } from "./next";

describe("the page to return to", () => {
  it("is kept when it is a page of this site", () => {
    for (const next of ["/", "/settings", "/oauth/authorize?client_id=a&redirect_uri=http%3A%2F%2F127.0.0.1%2Fcb&state=x+y", "/chat?draft=1#top"]) {
      expect(safeNext(next)).toBe(next);
    }
  });

  it("is the start page for everything else", () => {
    for (const next of [
      null, "", "settings", "https://evil.test", "//evil.test", "/\\evil.test", "/\t/evil.test", "/.//evil.test", "/a/..//evil.test",
      "javascript:alert(1)", "/api/account/export", "/sign-in?next=/x", `/${"a".repeat(5000)}`,
    ]) {
      expect(safeNext(next), String(next)).toBe("/");
    }
  });
});
