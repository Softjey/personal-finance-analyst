import { restoreChart } from "@/lib/dashboard/store";
import { mutate } from "@/lib/dataset/http";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  return mutate(request, null, async (_, userId) => ({ chart: restoreChart(userId, (await params).id) }));
}
