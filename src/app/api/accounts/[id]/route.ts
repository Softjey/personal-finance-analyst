import { deleteAccount, updateAccount } from "@/lib/dataset/edit";
import { existingUser, mutate } from "@/lib/dataset/http";
import { accountPatch } from "@/lib/dataset/schemas";
import { rememberUndo } from "@/lib/dataset/undo";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  return mutate(request, accountPatch, async (body) => {
    const userId = await existingUser();
    return { undo: rememberUndo(userId, updateAccount(userId, (await params).id, body)) };
  });
}

export async function DELETE(request: Request, { params }: Context) {
  return mutate(request, null, async () => {
    const userId = await existingUser();
    const snapshot = deleteAccount(userId, (await params).id);
    return { undo: rememberUndo(userId, snapshot), transactions: snapshot.transactions?.length ?? 0 };
  });
}
