import { deletePlanned, updatePlanned } from "@/lib/dataset/edit";
import { mutate } from "@/lib/dataset/http";
import { plannedPatch } from "@/lib/dataset/schemas";
import { rememberUndo } from "@/lib/dataset/undo";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  return mutate(request, plannedPatch, async (body, userId) => {
    return { undo: rememberUndo(userId, updatePlanned(userId, (await params).id, body)) };
  });
}

export async function DELETE(request: Request, { params }: Context) {
  return mutate(request, null, async (_, userId) => {
    return { undo: rememberUndo(userId, deletePlanned(userId, (await params).id)) };
  });
}
