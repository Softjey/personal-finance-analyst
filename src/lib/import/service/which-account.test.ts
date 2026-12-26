/** An assistant's import beside two accounts without numbers: it must not make a third unasked. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runTool } from "@/lib/agent/registry";
import type { ToolContext } from "@/lib/agent/types";
import { createUser } from "@/lib/auth/session";
import { createAccount } from "@/lib/dataset/store";
import { useTempDataDir } from "@/test-utils";

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
});
afterEach(() => temp.cleanup());

const assistant = () => {
  const userId = createUser();
  for (const name of ["Konto osobiste", "Oszczędności"]) createAccount(userId, { name, currency: "PLN" });
  return { userId, source: "mcp", lang: "pl", scopes: new Set(["read", "write", "full"]) } as unknown as ToolContext;
};

const ASKED = { accounts: [{ name: "PKO", status: "question", question: "number_missing" }], canConfirm: false };

const PARSER = `function parse(file) {
  return { accounts: [{ ref: "a", name: "PKO", currency: "PLN" }], transactions: file.rows.slice(1).filter((row) => row[0]).map((row) =>
    ({ accountRef: "a", date: row[0], amount: Number(row[1]), currency: row[2], description: row[3] })) };
}`;

describe("which account, asked of an assistant", () => {
  it("blocks saving a file read by the assistant's parser", async () => {
    const ctx = assistant();
    const text = "Date,Amount,Currency,Title\n2026-10-29,-6.53,PLN,Zabka\n2026-10-28,-156.35,PLN,Biedronka\n";
    const { files } = (await runTool(ctx, "upload_files", { files: [{ name: "pko.csv", text }] })) as { files: { id: string }[] };
    await runTool(ctx, "run_import_parser", { uploadId: files[0].id, code: PARSER });
    const draft = (await runTool(ctx, "build_import_draft", { uploadIds: [files[0].id] })) as { draftId: string };
    expect(draft).toMatchObject(ASKED);
    expect(await runTool(ctx, "finish_import", { action: "confirm", id: draft.draftId })).toMatchObject({ error: "open_questions" });
  });

  it("blocks saving rows the assistant typed in", async () => {
    const ctx = assistant();
    const added = (await runTool(ctx, "add_import_transactions", {
      statement: "pko.csv",
      batch: 0,
      accounts: [{ ref: "a", name: "PKO", currency: "PLN" }],
      transactions: [{ accountRef: "a", date: "2026-10-29", amount: -6.53, currency: "PLN", description: "Zabka" }],
    })) as { draftId: string };
    expect(added).toMatchObject(ASKED);
    expect(await runTool(ctx, "finish_import", { action: "confirm", id: added.draftId })).toMatchObject({ error: "open_questions" });
  });
});
