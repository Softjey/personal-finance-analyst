import { getUserId, requireUserId } from "@/lib/auth";
import { addAccount, requireNoDemo } from "@/lib/dataset/edit";
import { mutate } from "@/lib/dataset/http";
import { newAccount } from "@/lib/dataset/schemas";

export async function POST(request: Request) {
  return mutate(request, newAccount, async (body) => {
    // An account can be the first thing a visitor enters, so this is where the user gets created.
    const known = await getUserId();
    if (known) requireNoDemo(known, body.clearDemo);
    return { id: addAccount(await requireUserId(), body) };
  });
}
