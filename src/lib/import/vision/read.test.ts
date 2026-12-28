import { MockLanguageModelV4 } from "ai/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAllowance, meterModel } from "@/lib/ai";
import { createUser } from "@/lib/auth/session";
import { openUserDb } from "@/lib/db";
import { getDataset } from "@/lib/dataset";
import { buildPdf } from "@/lib/import/extract/fixtures/build";
import { buildDraft, getDraft, listUploads, runParser, saveUploads } from "@/lib/import/service";
import { confirmSeen } from "@/lib/import/service/test-statements";
import { useTempDataDir } from "@/test-utils";
import { buildPng } from "./fixtures";
import type { PictureAnswer } from "./read";

let temp: ReturnType<typeof useTempDataDir>;
let user: string;
beforeEach(() => {
  temp = useTempDataDir();
  user = createUser();
});
afterEach(() => {
  temp.cleanup();
  vi.unstubAllEnvs();
});

const row = (date: string, amount: number, description: string): PictureAnswer["rows"][number] => ({
  account: 0,
  date,
  dateText: `${date.slice(8)}.${date.slice(5, 7)}.${date.slice(0, 4)}`,
  amount,
  directionShown: true,
  description,
  counterparty: null,
  balanceAfter: null,
});

const answer = (rows: PictureAnswer["rows"], change: Partial<PictureAnswer> = {}): PictureAnswer => ({
  isStatement: true,
  accounts: [{ number: null, name: "Test card", currency: "PLN", currencyShown: true, openingBalance: null, closingBalance: null }],
  rows,
  unreadable: [],
  ...change,
});

const ROWS = [row("2026-03-13", -54.2, "LIDL TESTOWA"), row("2026-03-14", -43, "Netflix")];

const model = (value: PictureAnswer | string, finish: "stop" | "length" = "stop") =>
  new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }],
      finishReason: { unified: finish, raw: undefined },
      usage: {
        inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 200, text: 200, reasoning: 0 },
      },
      warnings: [],
    }),
  });

const send = async (bytes: Uint8Array, reader = model(answer(ROWS)), name = "screenshot.png") =>
  (await saveUploads(user, [{ name, bytes }], { model: reader }))[0];

const png = () => buildPng(40, 80);

describe("statements from pictures", () => {
  it("goes from a screenshot to saved transactions, keeping no picture", async () => {
    const reader = model(answer(ROWS));
    const upload = await send(png(), reader);
    expect(upload).toMatchObject({ ok: true, format: "image", rowCount: 2, parsed: true });
    expect(reader.doGenerateCalls[0].prompt.at(-1)).toMatchObject({
      content: [{ type: "file", mediaType: "image/png" }, { type: "text" }],
    });
    const stored = openUserDb(user).prepare("SELECT * FROM uploads").get() as Record<string, string>;
    expect(stored.fingerprint).toBe("");
    expect(JSON.stringify(stored)).not.toContain("iVBOR");

    if (!upload.ok) throw new Error(upload.error);
    const draft = await buildDraft(user, { uploadIds: [upload.id] });
    expect(draft.counts).toMatchObject({ rows: 2, included: 2 });
    expect(draft.reading).toEqual([]);
    expect(draft.fileWarnings).toEqual([{ file: "screenshot.png", code: "from_picture", count: 2 }]);
    await confirmSeen(user, draft.id);
    expect((await getDataset(user)).transactions.map((item) => item.amount).sort()).toEqual([-43, -54.2]);
    expect(openUserDb(user).prepare("SELECT COUNT(*) AS n FROM recipes").get()).toEqual({ n: 0 });

    // The same screen again: the usual duplicate detection finds both.
    const again = await send(png());
    if (!again.ok) throw new Error(again.error);
    expect((await buildDraft(user, { uploadIds: [again.id] })).counts).toMatchObject({ duplicates: 2, included: 0 });
  });

  it("lists what could not be read instead of adding it", async () => {
    const upload = await send(
      png(),
      model(
        answer([...ROWS, { ...row("2026-03-15", -10, "Kiosk"), date: "2026-03-??" }], {
          unreadable: [{ page: null, reason: "cut_off", seen: "16.03 Bakery" }],
        })
      )
    );
    expect(upload).toMatchObject({ ok: true, rowCount: 2, unread: 2 });
    expect(listUploads(user)[0].unread).toBe(2);
    if (!upload.ok) throw new Error(upload.error);
    const draft = await buildDraft(user, { uploadIds: [upload.id] });
    const warning = draft.fileWarnings.find((item) => item.code === "unreadable_rows");
    expect(warning?.details).toEqual([
      { reason: "cut_off", seen: "16.03 Bakery" },
      { reason: "other", seen: "15.03.2026 Kiosk" },
    ]);
    expect((await getDraft(user, draft.id)).rows).toHaveLength(2);
  });

  it("asks about the currency and the signs when the picture shows neither", async () => {
    const rows = ["Bakery", "Kiosk", "Pharmacy", "Books", "Taxi"].map((shop, i) => ({
      ...row(`2026-03-${13 + i}`, 10 + i, shop),
      directionShown: false,
    }));
    const upload = await send(
      png(),
      model(
        answer(rows, {
          accounts: [{ number: null, name: null, currency: "PLN", currencyShown: false, openingBalance: null, closingBalance: null }],
        })
      )
    );
    if (!upload.ok) throw new Error(upload.error);
    const draft = await buildDraft(user, { uploadIds: [upload.id] });
    expect(draft.reading.map((question) => [question.kind, question.suggested])).toEqual([
      ["currency", "PLN"],
      ["signs", "spending"],
    ]);
    expect(draft.canConfirm).toBe(false);
  });

  it("warns when balances show a misread amount", async () => {
    const rows = [
      { ...row("2026-03-13", -10, "Bakery"), balanceAfter: 90 },
      { ...row("2026-03-14", -10, "Kiosk"), balanceAfter: 50 },
    ];
    const upload = await send(png(), model(answer(rows)));
    if (!upload.ok) throw new Error(upload.error);
    const draft = await buildDraft(user, { uploadIds: [upload.id] });
    expect(draft.fileWarnings.map((item) => item.code)).toContain("balance_mismatch");
  });

  it("sends a scanned PDF as a document, up to ten pages", async () => {
    const reader = model(answer(ROWS));
    expect(await send(buildPdf([[], []]), reader, "scan.pdf")).toMatchObject({ ok: true, format: "pdf", rowCount: 2 });
    expect(reader.doGenerateCalls[0].prompt.at(-1)).toMatchObject({ content: [{ mediaType: "application/pdf" }, {}] });
    const long = model(answer(ROWS));
    expect(await send(buildPdf(Array.from({ length: 11 }, () => [])), long, "long.pdf")).toEqual({
      ok: false,
      name: "long.pdf",
      error: "too_many_scan_pages",
    });
    expect(long.doGenerateCalls).toHaveLength(0);
  });

  it.each([
    ["a picture of something else", model(answer([], { isStatement: false })), "unreadable"],
    ["nothing legible", model(answer([])), "unreadable"],
    ["an answer cut off before its end", model('{"rows":[', "length"), "image_too_dense"],
    ["an answer that is not the schema", model("Sure! Here are the rows."), "ai_failed"],
  ])("stores nothing from %s", async (_, reader, error) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await send(png(), reader)).toMatchObject({ ok: false, error });
    expect(listUploads(user)).toEqual([]);
  });

  it("needs AI, and stays inside the person's allowance", async () => {
    vi.stubEnv("AI_API_KEY", "");
    vi.stubEnv("AI_PROVIDER", "anthropic");
    const [off] = await saveUploads(user, [{ name: "a.png", bytes: png() }]);
    expect(off).toMatchObject({ ok: false, error: "image_needs_ai" });

    vi.stubEnv("AI_API_KEY", "test-key");
    vi.stubEnv("AI_WEEKLY_TOKENS", "1000");
    const reader = model(answer(ROWS));
    const [over] = await saveUploads(user, [{ name: "a.png", bytes: png() }], { model: meterModel(reader, { userId: user, ip: null }) });
    expect(over).toMatchObject({ ok: false, error: "ai_limit" });
    expect(reader.doGenerateCalls).toHaveLength(0);
  });

  it("reserves for a picture by what it costs, not by the length of its bytes", async () => {
    vi.stubEnv("AI_API_KEY", "test-key");
    vi.stubEnv("AI_WEEKLY_TOKENS", "100000");
    const big = new Uint8Array(2_000_000);
    big.set(png());
    expect(await send(big, meterModel(model(answer(ROWS)), { userId: user, ip: null }) as MockLanguageModelV4)).toMatchObject({ ok: true });
    expect(getAllowance(user).used).toBeLessThan(10_000);
  });

  it("is not read again by a parser", async () => {
    const upload = await send(png());
    if (!upload.ok) throw new Error(upload.error);
    const report = await runParser(user, upload.id, "function parse() { return null }");
    expect(report).toMatchObject({ ok: false, errors: [{ code: "already_read" }] });
  });
});
