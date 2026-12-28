import { z } from "zod";
import { getUserId } from "@/lib/auth";
import { openUserDb } from "@/lib/db";
import { getDataset } from "@/lib/dataset";
import { mutate } from "@/lib/dataset/http";
import { change, changeSchema } from "@/lib/personal/changes";
import { ruleStats } from "@/lib/personal/stats";
import { listMemory, listOwnAccounts, listRules, loadCatalog } from "@/lib/personal/store";

/** Everything the "Categories and rules" page shows. */
export async function GET() {
  const userId = await getUserId();
  if (!userId) {
    const { catalog } = await getDataset(null);
    return Response.json({ catalog, rules: [], ownAccounts: [], memory: [], accounts: [], counts: {}, examples: {}, ruleStats: [] });
  }
  const { categories, groups } = loadCatalog(userId);
  const accounts = openUserDb(userId).prepare("SELECT id, name, type, kind, currency FROM accounts ORDER BY created_at, rowid").all();
  // How many rows each category shows, after rules and edits.
  const counts: Record<string, number> = {};
  const merchants = new Map<string, Map<string, number>>();
  for (const row of (await getDataset(userId)).transactions) {
    if (row.isPlanned || row.mirrorOf) continue;
    counts[row.category] = (counts[row.category] ?? 0) + 1;
    let names = merchants.get(row.category);
    if (!names) merchants.set(row.category, (names = new Map()));
    names.set(row.merchant, (names.get(row.merchant) ?? 0) + 1);
  }
  // The three merchants met most often in each category.
  const examples = Object.fromEntries(
    [...merchants].map(([category, names]) => [category, [...names].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name]) => name)])
  );
  return Response.json({
    catalog: { categories, groups },
    rules: listRules(userId),
    ownAccounts: listOwnAccounts(userId),
    memory: listMemory(userId),
    accounts: accounts.map((account) => ({ ...account })),
    counts,
    examples,
    ruleStats: ruleStats(userId),
  });
}

export async function POST(request: Request) {
  return mutate(request, z.object({ change: changeSchema }), async (body, userId) => change(userId, body.change));
}
