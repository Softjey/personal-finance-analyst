import { z } from "zod";
import { openUserDb } from "@/lib/db";
import { mutate } from "@/lib/dataset/http";
import { deleteTransactions, LIMITS } from "@/lib/dataset/edit";
import { HistoryFullError, recordChange } from "@/lib/history";

const Body = z.strictObject({
  ids: z.union([z.array(z.string().min(1).max(100)).min(1).max(LIMITS.transactions), z.literal("all")]),
});

/** "Delete selected" and "Delete all transactions", as one change that can be undone. */
export async function POST(request: Request) {
  return mutate(request, Body, async ({ ids }, userId) => {
    const selected =
      ids === "all"
        ? (openUserDb(userId).prepare("SELECT id FROM transactions").all() as { id: string }[]).map((row) => row.id)
        : ids;
    try {
      const { changeId, counts } = recordChange(userId, { source: "ui", action: "delete" }, () => {
        if (selected.length) deleteTransactions(userId, selected);
      });
      return { changeId, deleted: counts.transactions?.deleted ?? 0 };
    } catch (error) {
      if (error instanceof HistoryFullError) return { ok: false, error: "history_full" };
      throw error;
    }
  });
}
