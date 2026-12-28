import { deleteAccount, updateAccount } from "@/lib/dataset/edit";
import { mutate } from "@/lib/dataset/http";
import { getUserFx } from "@/lib/dataset/user-fx";
import { accountPatch } from "@/lib/dataset/schemas";
import { rememberUndo } from "@/lib/dataset/undo";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  return mutate(request, accountPatch, async (body, userId) => {
    return { undo: rememberUndo(userId, updateAccount(userId, (await params).id, body, await getUserFx(userId))) };
  });
}

export async function DELETE(request: Request, { params }: Context) {
  return mutate(request, null, async (_, userId) => {
    const snapshot = deleteAccount(userId, (await params).id);
    return { undo: rememberUndo(userId, snapshot), transactions: snapshot.transactions?.length ?? 0 };
  });
}
