import { EditError } from "@/lib/dataset/edit";
import { mutate } from "@/lib/dataset/http";
import { undo } from "@/lib/dataset/undo";
import { z } from "zod";

/** Reverts the latest manual change (of any kind: transactions, accounts, planned, rules). */
export async function POST(request: Request) {
  return mutate(request, z.object({ token: z.uuid() }), async ({ token }, userId) => {
    if (!undo(userId, token)) throw new EditError("not_found");
    return {};
  });
}
