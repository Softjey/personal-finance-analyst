import { addTransaction, deleteTransactions, labelRows, setCategory, setInternal } from "@/lib/dataset/edit";
import { mutate } from "@/lib/dataset/http";
import { bulkPatch, ids, newTransaction } from "@/lib/dataset/schemas";
import { rememberUndo } from "@/lib/dataset/undo";
import { z } from "zod";

export async function POST(request: Request) {
  return mutate(request, newTransaction, async (body, userId) => ({ id: addTransaction(userId, body) }));
}

/** Category (optionally remembered per merchant), the own-transfer mark or labels, for one or many rows. */
export async function PATCH(request: Request) {
  return mutate(request, bulkPatch, async (body, userId) => {
    const snapshot =
      "category" in body
        ? setCategory(userId, body.ids, body.category, body.rememberMerchant)
        : "internal" in body
          ? setInternal(userId, body.ids, body.internal)
          : labelRows(userId, body.ids, body.addLabels, body.removeLabels);
    return { undo: rememberUndo(userId, snapshot), count: snapshot.transactions?.length ?? 0 };
  });
}

export async function DELETE(request: Request) {
  return mutate(request, z.object({ ids }), async (body, userId) => {
    const snapshot = deleteTransactions(userId, body.ids);
    return { undo: rememberUndo(userId, snapshot), count: snapshot.transactions?.length ?? 0 };
  });
}
