import { addAccount, requireNoDemo } from "@/lib/dataset/edit";
import { mutate } from "@/lib/dataset/http";
import { newAccount } from "@/lib/dataset/schemas";

export async function POST(request: Request) {
  return mutate(request, newAccount, async (body, userId) => {
    requireNoDemo(userId, body.clearDemo);
    return { id: addAccount(userId, body) };
  });
}
