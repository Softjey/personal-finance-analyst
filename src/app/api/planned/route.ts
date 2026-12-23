import { addPlanned } from "@/lib/dataset/edit";
import { existingUser, mutate } from "@/lib/dataset/http";
import { newPlanned } from "@/lib/dataset/schemas";

export async function POST(request: Request) {
  return mutate(request, newPlanned, async ({ clearDemo, ...item }) => ({
    id: addPlanned(await existingUser(), [item], clearDemo)[0],
  }));
}
