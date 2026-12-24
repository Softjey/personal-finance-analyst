import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth/session";
import { openUserDb } from "@/lib/db";
import { saveUploads } from "@/lib/import/service";
import { useTempDataDir } from "@/test-utils";
import { runHousekeeping } from "./housekeeping";

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => void (temp = useTempDataDir()));
afterEach(() => temp.cleanup());

describe("housekeeping", () => {
  it("deletes the files of a person who never comes back, after 7 days", async () => {
    const user = createUser();
    const bytes = new TextEncoder().encode("date,description,amount\n2026-01-02,Shop,-1\n");
    await saveUploads(user, [{ name: "a.csv", bytes }]);
    openUserDb(user).prepare("INSERT INTO import_drafts (id, data, created_at, updated_at) VALUES ('d', '{}', ?, ?)").run(Date.now(), Date.now());
    const left = () =>
      openUserDb(user).prepare("SELECT (SELECT COUNT(*) FROM uploads) + (SELECT COUNT(*) FROM import_drafts) AS n").get();

    runHousekeeping(Date.now() + 6 * 24 * 60 * 60 * 1000);
    expect(left()).toEqual({ n: 2 });
    runHousekeeping(Date.now() + 8 * 24 * 60 * 60 * 1000);
    expect(left()).toEqual({ n: 0 });
  });
});
