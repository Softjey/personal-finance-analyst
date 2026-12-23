import { addTransaction, deleteTransactions, setCategory, setInternal } from "@/lib/dataset/edit";
import { existingUser, mutate } from "@/lib/dataset/http";
import { bulkPatch, ids, newTransaction } from "@/lib/dataset/schemas";
import { rememberUndo } from "@/lib/dataset/undo";
import { z } from "zod";

export async function POST(request: Request) {
  return mutate(request, newTransaction, async (body) => ({ id: addTransaction(await existingUser(), body) }));
}

/** Category (optionally remembered per merchant) or the own-transfer mark, for one or many rows. */
export async function PATCH(request: Request) {
  return mutate(request, bulkPatch, async (body) => {
    const userId = await existingUser();
    const snapshot =
      "category" in body
        ? setCategory(userId, body.ids, body.category, body.rememberMerchant)
        : setInternal(userId, body.ids, body.internal);
    return { undo: rememberUndo(userId, snapshot), count: snapshot.transactions?.length ?? 0 };
  });
}

export async function DELETE(request: Request) {
  return mutate(request, z.object({ ids }), async (body) => {
    const userId = await existingUser();
    const snapshot = deleteTransactions(userId, body.ids);
    return { undo: rememberUndo(userId, snapshot), count: snapshot.transactions?.length ?? 0 };
  });
}
