import { deleteRule } from "@/lib/dataset/edit";
import { mutate } from "@/lib/dataset/http";
import { rememberUndo } from "@/lib/dataset/undo";

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return mutate(request, null, async (_, userId) => {
    return { undo: rememberUndo(userId, deleteRule(userId, (await params).id)) };
  });
}
