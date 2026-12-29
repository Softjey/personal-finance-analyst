import { describe, expect, it } from "vitest";
import { adoptable, MAX_FILES } from "@/components/chat/logic";
import type { ImportRecord } from "@/lib/import/service";
import { LANG_LOCALE, LANGS, translate } from "@/lib/i18n";
import {
  askable, historyDate, historyRows, isPhoto, pluralKey, viewOf, waitingFiles, type TrayFile,
} from "./logic";

describe("the waiting files", () => {
  it("are those that no draft has taken", () => {
    const upload = (id: string, name: string) => ({ id, name, rowCount: 1, knownRecipe: false, parsed: false });
    // Banks name every export alike: the second one is a new file, not the drafted one.
    const uploads = [upload("u1", "export.csv"), upload("u2", "export.csv")];
    expect(waitingFiles({ uploads, drafts: [{ id: "d", files: ["export.csv"], uploadIds: ["u1"] }] })).toEqual([uploads[1]]);
  });
});

describe("the start page", () => {
  const view = (waiting: number, tray: TrayFile["status"][] = [], step: string | null = null) =>
    viewOf({ step, waiting, tray: tray.map((status) => ({ status })) });

  it("goes from empty to waiting files to the assistant step", () => {
    expect(view(0)).toBe("empty");
    expect(view(0, ["uploading"])).toBe("waiting");
    expect(view(2)).toBe("waiting");
    expect(view(2, ["done"], "assistant")).toBe("assistant");
  });

  it("does not open the assistant step without files, or while one is still on its way", () => {
    expect(view(0, [], "assistant")).toBe("empty");
    expect(view(1, ["uploading"], "assistant")).toBe("waiting");
  });

  it("shows the error state only when nothing is left to continue with", () => {
    expect(view(0, ["error"])).toBe("error");
    expect(view(1, ["error", "done"])).toBe("waiting");
    expect(view(0, ["error", "waiting"])).toBe("waiting");
  });

  it("offers one button for each connected assistant", () => {
    const connection = (assistant: "claude" | "chatgpt" | null) => ({ assistant });
    expect(askable([])).toEqual({ known: [], other: false });
    expect(askable([connection("claude"), connection("chatgpt"), connection("claude"), connection(null)])).toEqual({
      known: ["claude", "chatgpt"],
      other: false,
    });
    expect(askable([connection(null)])).toEqual({ known: [], other: true });
  });

  it("tells a photo from a file with rows", () => {
    expect(isPhoto("zrzut_ekranu.JPG")).toBe(true);
    expect(isPhoto("Pekao_grudzien.pdf")).toBe(false);
  });
});

describe("the tray taking over files already uploaded", () => {
  it("adds only what it does not hold, up to the limit", () => {
    const uploads = [{ id: "a" }, { id: "b" }];
    expect(adoptable([{ upload: { id: "a" } }, {}], uploads)).toEqual([{ id: "b" }]);
    expect(adoptable(Array.from({ length: MAX_FILES }, () => ({})), uploads)).toEqual([]);
  });
});

describe("the import history", () => {
  const record: ImportRecord & { client?: string | null } = {
    id: "i1",
    status: "confirmed",
    confirmedAt: Date.UTC(2026, 11, 27, 12),
    files: ["a.csv", "b.pdf"],
    accounts: ["Main"],
    added: 61,
    skipped: 0,
    accountsCreated: 1,
  } as ImportRecord;

  it("is one row for each import, and says which assistant made it", () => {
    const rows = historyRows([{ ...record, client: "claude" }, { ...record, client: "chatgpt", status: "undone" }]);
    expect(rows.map(({ files, added, via, undone }) => ({ files, added, via, undone }))).toEqual([
      { files: 2, added: 61, via: "Claude", undone: false },
      { files: 2, added: 61, via: "ChatGPT", undone: true },
    ]);
  });

  it("says nothing about the assistant when nothing is recorded", () => {
    expect(historyRows([record, { ...record, client: null }, { ...record, client: "someone" }]).map((row) => row.via)).toEqual([null, null, null]);
  });

  it("gives the year only when it is not this one", () => {
    const now = Date.UTC(2026, 11, 28);
    expect(historyDate(record.confirmedAt, "uk-UA", now)).toBe("27 груд.");
    expect(historyDate(Date.UTC(2025, 0, 5), "uk-UA", now)).toContain("2025");
  });

  it.each([
    [1, "1 файл", "1 операція"],
    [2, "2 файли", "2 операції"],
    [5, "5 файлів", "5 операцій"],
    [21, "21 файл", "21 операція"],
  ])("counts %i in Ukrainian", (count, files, operations) => {
    const say = (base: string) => translate("uk", pluralKey(base, count, LANG_LOCALE.uk), { count });
    expect(say("impage.files")).toBe(files);
    expect(say("impage.operations")).toBe(operations);
  });

  it("has a plural form for any count in every language", () => {
    for (const lang of LANGS) {
      for (const count of [0, 1, 2, 5, 22, 101]) {
        const key = pluralKey("impage.operations", count, LANG_LOCALE[lang]);
        expect(translate(lang, key), `${lang} ${count}`).not.toBe(key);
      }
    }
  });
});
