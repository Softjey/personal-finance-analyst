/** Moving to a self-hosted copy: export here, import into an empty server, carry on with next month. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth/session";
import { openUserDb } from "@/lib/db";
import { getDataset } from "@/lib/dataset";
import { getSetting } from "@/lib/dataset/store";
import {
  buildDraft,
  confirmDraft,
  listImports,
  parseWithRecipe,
  runParser,
  saveUploads,
  undoImport,
  updateDraft,
} from "@/lib/import/service";
import { ALPHA_NUMBER, ALPHA_PARSER, alphaCsv, BETA_PARSER, betaCsv, confirmRequest, type AlphaRow, type BetaRow } from "@/lib/import/service/test-statements";
import { useTempDataDir } from "@/test-utils";
import { exportJson } from "./export";
import { importData, parseExport } from "./import";

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => void (temp = useTempDataDir()));
afterEach(() => temp.cleanup());

const JAN: AlphaRow[] = [
  { date: "2026-01-02", title: "LIDL TESTOWA", amount: -54.2 },
  { date: "2026-01-05", title: "Przelew own funds", amount: -500 },
  { date: "2026-01-08", title: "Zalando order 1234567", amount: -200 },
  { date: "2026-01-20", title: "Zwrot Zalando order 1234567", amount: 200 },
];
const FEB: AlphaRow[] = [{ date: "2026-02-02", title: "LIDL TESTOWA", amount: -61 }];
const JAN_BETA: BetaRow[] = [{ date: "2026-01-06", description: "Top-up przelew", amount: 500 }];
const FEB_BETA: BetaRow[] = [{ date: "2026-02-07", description: "Netflix", amount: -43 }];
const MAR: AlphaRow[] = [{ date: "2026-03-02", title: "LIDL TESTOWA", amount: -70 }];

const upload = async (user: string, name: string, text: string, code?: string) => {
  const [result] = await saveUploads(user, [{ name, bytes: new TextEncoder().encode(text) }]);
  if (!result.ok) throw new Error(result.error);
  // Without code, the saved parser has to do it: after a move there may be no AI at all.
  if (code) expect((await runParser(user, result.id, code)).errors).toEqual([]);
  else expect((await parseWithRecipe(user, result.id)).status).toBe("parsed");
  return result.id;
};

const confirm = (user: string, draft: string) => confirmDraft(confirmRequest(draft), user, draft);
const accountIds = (user: string) =>
  (openUserDb(user).prepare("SELECT id FROM accounts ORDER BY created_at, rowid").all() as { id: string }[]).map((row) => row.id);
const view = async (user: string) => {
  const data = await getDataset(user);
  return {
    balances: data.accounts.map((account) => [account.accountAlias, account.startBalance, account.currentBalance]),
    rows: data.transactions.map((row) => [row.bookingDateISO, row.amount, row.category, row.isInternalTransfer, Boolean(row.refundOf)]),
  };
};

describe("moving to another server", () => {
  it("takes next month's statement on the same accounts, without duplicates, and undo still works", async () => {
    const old = createUser();
    const first = [
      await upload(old, "alpha-jan.csv", alphaCsv(JAN, 1000), ALPHA_PARSER),
      await upload(old, "beta-jan.csv", betaCsv(JAN_BETA, 100), BETA_PARSER),
    ];
    const january = (await buildDraft(old, { uploadIds: first })).id;
    await confirm(old, january);
    const before = await view(old);
    const ids = accountIds(old);
    const file = [...exportJson(old)].join("");

    const salt = getSetting<string>(old, "import.numberSalt")!;
    const hashes = JSON.parse(
      (openUserDb(old).prepare("SELECT number_hash AS h FROM accounts WHERE number_hash IS NOT NULL").get() as { h: string }).h
    ) as string[];
    for (const secret of [salt, ...hashes, ALPHA_NUMBER, ALPHA_NUMBER.slice(4)]) expect(file).not.toContain(secret);

    // A different server: nothing of the old one is there.
    temp.cleanup();
    temp = useTempDataDir();
    const user = createUser();
    importData(user, parseExport(file));
    expect(await view(user)).toEqual(before);
    expect(listImports(user).map((item) => item.id)).toEqual([january]);

    const overlap = [
      await upload(user, "alpha-feb.csv", alphaCsv([...JAN, ...FEB], 1000)),
      await upload(user, "beta-feb.csv", betaCsv([...JAN_BETA, ...FEB_BETA], 100)),
    ];
    const draft = await buildDraft(user, { uploadIds: overlap });
    // The number cannot be checked against anything, so it is asked once; the other account is known.
    expect(draft.accounts.map((account) => [account.status, account.question])).toEqual([
      ["question", "partial_number"],
      ["matched", undefined],
    ]);
    expect(draft.canConfirm).toBe(false);
    const [asked] = draft.accounts;
    const answered = await updateDraft(user, draft.id, [
      { type: "account", id: asked.id, target: { accountId: asked.candidates[0].accountId } },
    ]);
    expect(answered.counts).toMatchObject({ duplicates: JAN.length + JAN_BETA.length, possible: 0, included: 2 });
    await confirm(user, draft.id);
    expect(accountIds(user)).toEqual(ids);
    expect((await view(user)).rows).toHaveLength(before.rows.length + 2);

    const next = await buildDraft(user, { uploadIds: [await upload(user, "alpha-mar.csv", alphaCsv(MAR, 384.8))] });
    expect(next.accounts.map((account) => account.status)).toEqual(["matched"]);

    // The January import, made on the old server, can still be taken back: February had its rows.
    const after = await view(user);
    undoImport(user, january);
    expect(await view(user)).toEqual(after);
    undoImport(user, draft.id);
    expect(accountIds(user)).toEqual([]);
  });
});
