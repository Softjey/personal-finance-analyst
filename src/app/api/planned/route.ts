import { addPlanned } from "@/lib/dataset/edit";
import { mutate } from "@/lib/dataset/http";
import { newPlanned } from "@/lib/dataset/schemas";

export async function POST(request: Request) {
  return mutate(request, newPlanned, async ({ clearDemo, ...item }, userId) => ({
    id: addPlanned(userId, [item], clearDemo)[0],
  }));
}
