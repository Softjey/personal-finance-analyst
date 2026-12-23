import { updateTransaction } from "@/lib/dataset/edit";
import { existingUser, mutate } from "@/lib/dataset/http";
import { transactionPatch } from "@/lib/dataset/schemas";
import { rememberUndo } from "@/lib/dataset/undo";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return mutate(request, transactionPatch, async (body) => {
    const userId = await existingUser();
    return { undo: rememberUndo(userId, updateTransaction(userId, (await params).id, body)) };
  });
}
