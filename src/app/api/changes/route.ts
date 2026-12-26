import { getUserId, signInRequired } from "@/lib/auth";
import { mutate } from "@/lib/dataset/http";
import { clearHistory, listChanges } from "@/lib/history";

/** The history of bulk and agent changes, newest first. Guests may read their own (always empty). */
export async function GET() {
  const userId = await getUserId();
  if (!userId) return signInRequired();
  return Response.json({ changes: listChanges(userId) }, { headers: { "cache-control": "no-store" } });
}

/** Forgets the history: what was deleted can then not be brought back. */
export async function DELETE(request: Request) {
  return mutate(request, null, async (_, userId) => {
    clearHistory(userId);
    return {};
  });
}
