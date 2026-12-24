import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { cleanupOAuth, registerClient } from "@/lib/oauth/clients";
import { createCode, createPersonalToken, exchangeCode, refreshTokens, verifyBearer } from "@/lib/oauth/tokens";
import { createSession, createUser, resolveSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/ai/rate-limit";
import { openAppDb, openUserDb } from "@/lib/db";
import { getDataset } from "@/lib/dataset";
import { LIMITS } from "@/lib/dataset/edit";
import { createAccount, getSetting, insertPlanned, insertTransactions, saveCategoryRule, setSetting } from "@/lib/dataset/store";
import { loadDemo } from "@/lib/demo/load";
import { useTempDataDir } from "@/test-utils";
import { eraseAccount, hasAccessKey, hasContent, replaceAccessKey } from "./account";
import { download, exportCsv, exportJson } from "./export";
import { importData, parseExport } from "./import";
import { inactiveAccountDays, maybeRemoveInactiveAccounts, removeInactiveAccounts } from "./retention";

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => void (temp = useTempDataDir()));
afterEach(() => {
  temp.cleanup();
  vi.unstubAllEnvs();
});

const DAY = 24 * 60 * 60 * 1000;
const json = (userId: string) => [...exportJson(userId)].join("");

/** A synthetic account with every kind of row, plus things that must never be exported. */
const seed = (userId = createUser(), transactions = 2) => {
  const account = createAccount(userId, { name: "Основний", currency: "UAH", number: "UA001234567890", balance: 100, balanceDate: "2026-03-01" });
  const ids = insertTransactions(userId, [
    { accountId: account, date: "2026-02-01", description: "Крамниця, вул. Тестова", amount: -10.5, category: "Groceries", source: "import", importId: "imp1" },
    { accountId: account, date: "2026-02-02", description: "Повернення", amount: 10.5, category: "Groceries" },
    ...Array.from({ length: transactions - 2 }, (_, index) => ({
      accountId: account,
      date: "2026-01-15",
      description: `row ${index}`,
      amount: -1,
      category: "Dining" as const,
    })),
  ]);
  openUserDb(userId).prepare("UPDATE transactions SET refund_of = ? WHERE id = ?").run(ids[0], ids[1]);
  insertPlanned(userId, [{ accountId: account, date: "2026-04-01", description: "Оренда", amount: -500 }]);
  saveCategoryRule(userId, "крамниця", "Shopping");
  setSetting(userId, "displayCurrency", "UAH");
  setSetting(userId, "undo", { token: "UNDO-SECRET" });
  const db = openUserDb(userId);
  db.prepare("INSERT INTO recipes VALUES ('r1', 'fp', 'Test bank', 'function parse() {}', 1, NULL)").run();
  db.prepare("INSERT INTO chats VALUES ('c1', 'Привіт', 1, 2)").run();
  db.prepare("INSERT INTO messages VALUES ('m1', 'c1', 'user', 'Скільки?', 1)").run();
  db.prepare(
    `INSERT INTO uploads (id, name, format, rows, text, fingerprint, row_count, created_at, expires_at)
     VALUES ('u1', 'x.csv', 'csv', '[]', 'RAW-UPLOAD', 'fp', 1, 1, 2)`
  ).run();
  db.prepare("INSERT INTO import_drafts (id, data, created_at, updated_at) VALUES ('d1', 'DRAFT-DATA', 1, 1)").run();
  return userId;
};

describe("export and import", () => {
  it("moves everything to another account and nothing temporary or secret", async () => {
    const from = seed();
    replaceAccessKey(from, createSession(from));
    loadDemo(from, "2026-03-01");
    const file = json(from);
    for (const secret of ["UNDO-SECRET", "RAW-UPLOAD", "DRAFT-DATA", "isDemo", "access_key", "_hash", "numberSalt", "numberHash"]) {
      expect(file).not.toContain(secret);
    }

    const data = parseExport(file);
    expect(data.accounts).toHaveLength(1);
    const to = createUser();
    loadDemo(to, "2026-03-01");
    expect(importData(to, data)).toEqual({ accounts: 1, transactions: 2 });

    const strip = (text: string) => ({ ...JSON.parse(text), exportedAt: null });
    expect(strip(json(to))).toEqual(strip(file));
    const dataset = await getDataset(to);
    expect(dataset.isDemo).toBe(false);
    expect(dataset.displayCurrency).toBe("UAH");
    expect(dataset.transactions.find((row) => !row.isPlanned)?.category).toBe("Shopping");
  });

  it("streams a large history in pages", async () => {
    const userId = seed(createUser(), 2500);
    let chunks = 0;
    for (const chunk of exportJson(userId)) chunks += chunk.length > 0 ? 1 : 0;
    expect(chunks).toBeGreaterThan(10);
    const text = await download(exportJson(userId), "x.json", "application/json").text();
    expect(parseExport(text).transactions).toHaveLength(2500);
    const lines = [...exportCsv(userId, "en")].join("").trimEnd().split("\r\n");
    expect(new Set(lines).size).toBe(2501);
  });

  it("writes CSV for Excel: BOM, Cyrillic and no live formulas", () => {
    const userId = createUser();
    const account = createAccount(userId, { name: "=cmd", currency: "UAH" });
    const attacks = ['=HYPERLINK("http://x")', "+1+1", "-2+3", "@SUM(A1)", "  =1", "\t=1", "ok;=1", "ok,=1", "ok\n=1", "＝1"];
    insertTransactions(
      userId,
      attacks.map((description) => ({ accountId: account, date: "2026-01-01", description, amount: -1.5, category: "Dining" }))
    );
    for (const [lang, other] of [["uk", ","], ["en", ";"]] as const) {
      const csv = [...exportCsv(userId, lang)].join("");
      expect(csv.startsWith("\uFEFF")).toBe(true);
      expect(csv).toContain(lang === "uk" ? `"Дата";"Рахунок"` : `"Date","Account"`);
      expect(csv).toContain(lang === "uk" ? "-1,50" : "-1.50");
      // No quoted cell starts as a formula, even if Excel splits the line on the other separator.
      expect(csv).not.toMatch(/(^|[;,])"[ \t]*[=+\-@＝]/m);
      expect(csv).not.toMatch(new RegExp(`[${other}\\t\\n][ ]*[=+@＝]`));
      expect(csv).toContain(`"'=cmd"`);
    }
  });

  it("rejects damaged, foreign and newer files, and accounts that have data", () => {
    const good = JSON.parse(json(seed()));
    const bad: unknown[] = [
      "not json",
      { ...good, extra: 1 },
      { ...good, accounts: [] },
      { ...good, accounts: [good.accounts[0], good.accounts[0]] },
      { ...good, transactions: [{ ...good.transactions[0], date: "2026-02-30" }] },
      { ...good, transactions: [{ ...good.transactions[0], amount: "1" }] },
      { ...good, transactions: [{ ...good.transactions[0], category: "Nope" }] },
      { ...good, format: "other" },
    ];
    for (const value of bad) {
      expect(() => parseExport(typeof value === "string" ? value : JSON.stringify(value))).toThrow("invalid_file");
    }
    expect(() => parseExport(JSON.stringify({ ...good, version: 2 }))).toThrow("unsupported_version");
    expect(() => importData(seed(), parseExport(JSON.stringify(good)))).toThrow("not_empty");
  });

  it("imports all or nothing", () => {
    const data = parseExport(json(seed()));
    const to = createUser();
    // Passes validation, fails in the database at the very end.
    data.chats.push({ ...data.chats[0] });
    expect(() => importData(to, data)).toThrow();
    expect(hasContent(to)).toBe(false);
  });
});

/** Every file under DATA_DIR, as bytes. */
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name);
    return statSync(file).isDirectory() ? files(file) : [file];
  });

describe("import of hostile or unusual files", () => {
  it("stops at the first bad item instead of collecting an error for every one", () => {
    const good = JSON.parse(json(createUser()));
    const rows = Array(200_000).fill('{"a":1,"b":2,"c":3}').join(",");
    const file = JSON.stringify(good).replace('"transactions":[]', `"transactions":[${rows}]`);
    const before = process.memoryUsage().heapUsed;
    expect(() => parseExport(file)).toThrow("invalid_file");
    expect(process.memoryUsage().heapUsed - before).toBeLessThan(400e6);
  });

  it("refuses millions of tiny objects before reading them", () => {
    const parse = vi.spyOn(JSON, "parse");
    expect(() => parseExport(`[${"{},".repeat(2_000_000)}{}]`)).toThrow("invalid_file");
    expect(parse).not.toHaveBeenCalled();
    parse.mockRestore();
  });

  it("takes back a rule made from a long bank description", () => {
    const from = seed();
    saveCategoryRule(from, "Оплата товарів ".repeat(60), "Dining");
    const to = createUser();
    importData(to, parseExport(json(from)));
    expect(hasContent(to)).toBe(true);
  });

  it("drops an undo that could bring demo rows back", () => {
    const to = createUser();
    loadDemo(to, "2026-03-01");
    setSetting(to, "undo", { token: "t" });
    importData(to, parseExport(json(seed())));
    expect(getSetting(to, "undo")).toBeNull();
  });
});

describe("delete everything", () => {
  it("ends an export that is still streaming, without recreating the file", () => {
    const userId = seed(createUser(), 2500);
    const chunks = exportJson(userId);
    chunks.next();
    chunks.next();
    eraseAccount(userId);
    expect(() => [...chunks]).toThrow("Unknown user");
    expect(files(temp.dir).some((file) => file.includes(userId))).toBe(false);
  });

  it("leaves no file, row or trace of the user id on disk", () => {
    const userId = seed();
    const other = seed();
    const token = createSession(userId);
    replaceAccessKey(userId, token);
    rateLimit(`upload:${userId}`, 5, 60_000, { userId });
    openAppDb().prepare("INSERT INTO ai_usage (user_id, created_at) VALUES (?, ?)").run(userId, Date.now());

    eraseAccount(userId);

    for (const file of files(temp.dir)) {
      expect(file).not.toContain(userId);
      expect(readFileSync(file).includes(userId), file).toBe(false);
    }
    expect(resolveSession(token)).toBeNull();
    expect(() => openUserDb(userId)).toThrow();
    expect(hasContent(other)).toBe(true);
  });
});

describe("access key", () => {
  it("signs out other devices when replaced, not when first created", () => {
    const userId = createUser();
    const here = createSession(userId);
    const there = createSession(userId);
    replaceAccessKey(userId, here);
    expect(hasAccessKey(userId)).toBe(true);
    expect(resolveSession(there)).toBe(userId);
    replaceAccessKey(userId, here);
    expect(resolveSession(there)).toBeNull();
    expect(resolveSession(here)).toBe(userId);
  });
});

describe("assistants and the access key", () => {
  it("disconnects them when the key is replaced, not when it is first created", () => {
    const userId = createUser();
    const other = createUser();
    const session = createSession(userId);
    const token = () => createPersonalToken({ userId, scopes: ["read", "write"], lang: "en", label: "x" }).token;
    const theirs = createPersonalToken({ userId: other, scopes: ["read"], lang: "en", label: "y" }).token;
    const first = token();
    replaceAccessKey(userId, session);
    expect(verifyBearer(first, "r")).not.toBeNull();
    const second = token();
    replaceAccessKey(userId, session);
    expect(verifyBearer(first, "r")).toBeNull();
    expect(verifyBearer(second, "r")).toBeNull();
    expect(verifyBearer(theirs, "r")).not.toBeNull();
  });
});

describe("retention", () => {
  it("is off unless a positive whole number is set", () => {
    for (const raw of [undefined, "", "0", "-5", "1.5", "30d"]) expect(inactiveAccountDays(raw)).toBe(0);
    expect(inactiveAccountDays(" 90 ")).toBe(90);
  });

  it("keeps an account used only through an assistant, also after its tokens were purged", () => {
    const now = Date.now();
    const userId = createUser(now - 200 * DAY);
    const clientId = registerClient({ redirect_uris: ["http://localhost/callback"] }, now - 80 * DAY).client_id;
    const verifier = "a".repeat(43);
    const code = createCode(
      {
        userId,
        scopes: ["read"],
        lang: "en",
        clientId,
        codeChallenge: createHash("sha256").update(verifier).digest("base64url"),
        redirectUri: "http://localhost/callback",
        resource: "r",
      },
      now - 80 * DAY
    );
    const first = exchangeCode({ code, clientId, redirectUri: "http://localhost/callback", codeVerifier: verifier }, now - 80 * DAY);
    const tokens = refreshTokens({ refreshToken: first.refresh_token, clientId }, now - 2 * DAY);
    expect(verifyBearer(tokens.access_token, "r", now - 2 * DAY)).not.toBeNull();
    // The hour-long access token, which held the date of that call, is gone by now.
    cleanupOAuth(now);
    vi.stubEnv("INACTIVE_ACCOUNT_DAYS", "30");
    expect(removeInactiveAccounts(now)).toBe(0);
  });

  it("drops week-old IP hashes on a visit, even when nothing calls the model", () => {
    const now = Date.now() + 2 * DAY;
    const insert = openAppDb().prepare("INSERT INTO ai_usage (ip_hash, created_at) VALUES (?, ?)");
    insert.run("old", now - 8 * DAY);
    insert.run("new", now - DAY);
    maybeRemoveInactiveAccounts(now);
    const hashes = openAppDb().prepare("SELECT ip_hash FROM ai_usage ORDER BY id").all() as { ip_hash: string | null }[];
    expect(hashes.map((row) => row.ip_hash)).toEqual([null, "new"]);
  });

  it("removes only accounts unused in the browser and by assistants", () => {
    const now = Date.now();
    const old = now - 100 * DAY;
    const stale = createUser(old);
    seed(stale);
    const visited = createUser(old);
    const token = createSession(visited, old);
    resolveSession(token, now);
    const connected = createUser(old);
    // Only the columns retention reads matter; any other required one gets a filler.
    const assistant = { token_hash: "h", kind: "personal", user_id: connected, scopes: "read", created_at: old, last_used_at: now - DAY };
    const required = (openAppDb().prepare("PRAGMA table_info(oauth_tokens)").all() as { name: string; notnull: number }[])
      .filter((column) => column.notnull && !(column.name in assistant))
      .map((column) => column.name);
    const row: Record<string, string | number> = { ...assistant, ...Object.fromEntries(required.map((name) => [name, "x"])) };
    openAppDb()
      .prepare(`INSERT INTO oauth_tokens (${Object.keys(row)}) VALUES (${Object.keys(row).map(() => "?")})`)
      .run(...Object.values(row));
    const fresh = createUser(now);
    const left = () => (openAppDb().prepare("SELECT id FROM users").all() as { id: string }[]).map((row) => row.id);

    expect(removeInactiveAccounts(now)).toBe(0);
    vi.stubEnv("INACTIVE_ACCOUNT_DAYS", "90");
    expect(removeInactiveAccounts(now)).toBe(1);
    expect(left().sort()).toEqual([visited, connected, fresh].sort());
    expect(() => openUserDb(stale)).toThrow();
  });
});

describe("an account file that would slow the server for everybody", () => {
  it("is refused when it holds more rules than the app keeps", () => {
    const rules = Array.from({ length: LIMITS.rules + 1 }, (_, i) => ({ id: `r${i}`, pattern: `shop ${i}`, category: "Groceries", createdAt: 1 }));
    const file = {
      format: "account-balance-analyzer", version: 1, exportedAt: "2026-01-01T00:00:00.000Z", settings: {},
      accounts: [], transactions: [], planned: [], imports: [], categoryRules: rules, recipes: [], chats: [],
    };
    expect(() => parseExport(JSON.stringify(file))).toThrow("invalid_file");
    expect(() => parseExport(JSON.stringify({ ...file, categoryRules: rules.slice(1) }))).not.toThrow();
  });
});
