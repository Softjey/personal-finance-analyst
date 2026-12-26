import { z } from "zod";
import { getUserId } from "@/lib/auth";
import { openUserDb } from "@/lib/db";
import { getDataset } from "@/lib/dataset";
import { mutate } from "@/lib/dataset/http";
import { change, changeSchema } from "@/lib/personal/changes";
import { listMemory, listOwnAccounts, listRules, loadCatalog } from "@/lib/personal/store";

/** Everything the "Categories and rules" page shows. */
export async function GET() {
  const userId = await getUserId();
  if (!userId) {
    const { catalog } = await getDataset(null);
    return Response.json({ catalog, rules: [], ownAccounts: [], memory: [], accounts: [], counts: {} });
  }
  const { categories, groups } = loadCatalog(userId);
  const accounts = openUserDb(userId).prepare("SELECT id, name, type, currency FROM accounts ORDER BY created_at, rowid").all();
  // How many rows each category shows, after rules and edits.
  const counts: Record<string, number> = {};
  for (const row of (await getDataset(userId)).transactions) {
    if (!row.isPlanned && !row.mirrorOf) counts[row.category] = (counts[row.category] ?? 0) + 1;
  }
  return Response.json({
    catalog: { categories, groups },
    rules: listRules(userId),
    ownAccounts: listOwnAccounts(userId),
    memory: listMemory(userId),
    accounts: accounts.map((account) => ({ ...account })),
    counts,
  });
}

export async function POST(request: Request) {
  return mutate(request, z.object({ change: changeSchema }), async (body, userId) => change(userId, body.change));
}
