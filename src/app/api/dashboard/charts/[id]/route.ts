import { deleteChart } from "@/lib/dashboard/store";
import { mutate } from "@/lib/dataset/http";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, { params }: Context) {
  return mutate(request, null, async (_, userId) => deleteChart(userId, (await params).id));
}
