/** Databases as the released version left them, opened by this one. */
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSecret, hashSecret } from "@/lib/auth/session";
import { readChat } from "@/lib/chat/store";
import { getDataset } from "@/lib/dataset";
import { listImports, undoImport } from "@/lib/import/service";
import { verifyBearer } from "@/lib/oauth/tokens";
import { listRules } from "@/lib/personal";
import { useTempDataDir } from "@/test-utils";
import { closeAll, openUserDb } from ".";
import { APP_MIGRATIONS, USER_MIGRATIONS } from "./migrations";
import { userDbPath } from "./paths";
import { openDatabase } from "./sqlite";

/** How many migrations the released version has: it only ever grows with a release. */
const RELEASED = { app: 2, user: 1 };

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => void (temp = useTempDataDir()));
afterEach(() => temp.cleanup());

describe("upgrading from the released version", () => {
  it("keeps rules, manual categories, chats, imports and tokens", async () => {
    const userId = randomUUID().replaceAll("-", "");
    const token = `pfa_pt_${createSecret()}`;
    const dir = path.dirname(userDbPath(userId));
    mkdirSync(dir, { recursive: true });
    const app = openDatabase(path.join(path.dirname(dir), "app.db"), APP_MIGRATIONS.slice(0, RELEASED.app));
    app.prepare("INSERT INTO users (id, created_at) VALUES (?, 1)").run(userId);
    app
      .prepare(
        "INSERT INTO oauth_tokens (token_hash, grant_id, kind, client_id, user_id, scopes, lang, label, resource, created_at, expires_at) VALUES (?, 'g', 'personal', NULL, ?, 'read write', 'en', 'old', NULL, 1, NULL)"
      )
      .run(hashSecret(token), userId);
    app.close();

    const old = openDatabase(userDbPath(userId), USER_MIGRATIONS.slice(0, RELEASED.user));
    old.exec("INSERT INTO accounts (id, name, currency, balance, balance_date, import_id, created_at) VALUES ('a', 'Main', 'EUR', 100, '2026-05-31', NULL, 1)");
    const row = old.prepare(
      "INSERT INTO transactions (id, account_id, date, description, merchant, amount, category, manual_category, import_id, source, created_at) VALUES (?, 'a', ?, ?, ?, ?, ?, ?, ?, 'import', 1)"
    );
    row.run("t1", "2026-05-01", "Corner Shop", "Corner Shop", -20, "Dining", "Dining", null);
    row.run("t2", "2026-05-02", "Lidl market", "Lidl market", -30, "Other Expense", null, null);
    row.run("t3", "2026-05-03", "Bakery", "Bakery", -5, "Coffee & Bakery", null, "i1");
    old.exec("INSERT INTO category_rules (id, pattern, category, created_at) VALUES ('r', 'lidl', 'Groceries', 1)");
    old.exec("INSERT INTO chats (id, title, created_at, updated_at) VALUES ('c', 'Spending', 1, 1)");
    old
      .prepare("INSERT INTO messages (id, chat_id, role, content, created_at) VALUES ('m', 'c', 'user', ?, 1)")
      .run(JSON.stringify({ ui: { id: "m1", role: "user", parts: [{ type: "text", text: "hi" }] } }));
    old
      .prepare("INSERT INTO import_drafts (id, status, data, created_at, updated_at) VALUES ('i1', 'confirmed', ?, 1, 1)")
      .run(JSON.stringify({ id: "i1", status: "confirmed", files: ["may.csv"], accounts: ["Main"], added: 1, skipped: 0, accountsCreated: 0, anchors: [], confirmedAt: 1 }));
    old.close();
    closeAll();

    const data = await getDataset(userId);
    expect(data.transactions.map((item) => item.category).sort()).toEqual(["Coffee & Bakery", "Dining", "Groceries"]);
    expect(listRules(userId)).toMatchObject([{ actions: { category: "Groceries" }, createdBy: "migrated" }]);
    expect(readChat(userId, "c")?.messages).toHaveLength(1);
    expect(listImports(userId)).toHaveLength(1);
    expect(verifyBearer(token, "https://app.example/api/mcp")).toMatchObject({ userId, scopes: ["read", "write"] });
    undoImport(userId, "i1");
    expect(openUserDb(userId).prepare("SELECT COUNT(*) AS n FROM transactions").get()).toEqual({ n: 2 });

    // Starting again changes nothing.
    closeAll();
    expect(listRules(userId)).toHaveLength(1);

    // Rolled back, the released version still finds what it reads.
    closeAll();
    const rolledBack = openDatabase(userDbPath(userId), USER_MIGRATIONS.slice(0, RELEASED.user));
    expect(rolledBack.prepare("SELECT pattern, category FROM category_rules").all()).toEqual([{ pattern: "lidl", category: "Groceries" }]);
    rolledBack.close();
  });
});
