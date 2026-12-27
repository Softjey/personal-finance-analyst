import { describe, expect, it } from "vitest";
import { ASSISTANTS } from "@/components/mcp/catalog";
import { adoptable, MAX_FILES } from "@/components/chat/logic";
import type { ImportRecord } from "@/lib/import/service";
import { LANG_LOCALE, LANGS, translate } from "@/lib/i18n";
import {
  ACTIVE_MS, askable, handoff, historyDate, historyRows, isPhoto, phaseOf, pluralKey, toAssistant, toWay, viewOf, waitingFiles,
  type ImportStatus, type TrayFile,
} from "./logic";

const status = (patch: Partial<ImportStatus> = {}): ImportStatus => ({ uploads: [], drafts: [], questions: 0, connections: [], ...patch });
const file = { id: "u1", name: "a.csv", rowCount: 3 };

describe("the handoff to an assistant", () => {
  const request = "Імпортуй & перевір?";

  it("carries the request only in documented links, fully encoded", () => {
    for (const { id: assistant } of ASSISTANTS) {
      const { web, app } = handoff(assistant, request);
      expect(web ?? "").not.toContain(encodeURIComponent(request));
      if (app) expect(new URL(app).searchParams.get(assistant === "codex" ? "prompt" : assistant === "cursor" ? "text" : "q")).toBe(request);
    }
    expect(handoff("chatgpt", request).app).toBeUndefined();
    expect(handoff("vscode", request)).toEqual({});
  });
});

describe("what the page says is happening", () => {
  const now = 10_000_000;

  it("goes from files to the draft", () => {
    expect(phaseOf(status(), now)).toBe("empty");
    expect(phaseOf(status({ uploads: [file] }), now)).toBe("received");
    const active = { assistant: "claude" as const, lastUsedAt: now - 1000 };
    expect(phaseOf(status({ uploads: [file], connections: [active] }), now)).toBe("reading");
    expect(phaseOf(status({ uploads: [file], connections: [{ ...active, lastUsedAt: now - ACTIVE_MS }] }), now)).toBe("received");
    const drafts = [{ id: "d", files: ["a.csv"] }];
    expect(phaseOf(status({ drafts, questions: 2 }), now)).toBe("questions");
    expect(phaseOf(status({ drafts }), now)).toBe("ready");
  });

  it("lists only files that no draft has taken", () => {
    const uploads = [file, { id: "u2", name: "b.csv", rowCount: 1 }];
    expect(waitingFiles(status({ uploads, drafts: [{ id: "d", files: ["a.csv"] }] }))).toEqual([uploads[1]]);
  });

  it("ignores a stored choice it does not know", () => {
    expect(toWay("own")).toBe("own");
    expect(toWay("x")).toBeNull();
    expect(toAssistant("nobody")).toBe("claude");
    expect(toAssistant("gemini")).toBe("gemini");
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
    const connection = (assistant: "claude" | "chatgpt" | null) => ({ assistant, lastUsedAt: null });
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
