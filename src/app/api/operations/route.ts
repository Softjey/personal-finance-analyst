import { mutate } from "@/lib/dataset/http";
import { addManualOperation, manualOperation } from "@/lib/dataset/manual-add";

export async function POST(request: Request) {
  return mutate(request, manualOperation, async (body, userId) => ({ ids: addManualOperation(userId, body) }));
}
