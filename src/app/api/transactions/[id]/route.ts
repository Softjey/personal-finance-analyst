import { updateTransaction } from "@/lib/dataset/edit";
import { mutate } from "@/lib/dataset/http";
import { transactionPatch } from "@/lib/dataset/schemas";
import { rememberUndo } from "@/lib/dataset/undo";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return mutate(request, transactionPatch, async (body, userId) => {
    return { undo: rememberUndo(userId, updateTransaction(userId, (await params).id, body)) };
  });
}
