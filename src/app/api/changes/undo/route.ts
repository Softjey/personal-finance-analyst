import { z } from "zod";
import { mutate } from "@/lib/dataset/http";
import { undoChange } from "@/lib/history";

const Body = z.strictObject({ id: z.string().min(1).max(100), skipConflicts: z.boolean().optional() });

/** Takes one change back. A refusal (conflicts, already undone) is an answer, not an HTTP error. */
export async function POST(request: Request) {
  return mutate(request, Body, async ({ id, skipConflicts }, userId) => {
    const result = undoChange(userId, id, { source: "ui", skipConflicts });
    return result.ok
      ? { skipped: result.skipped.length }
      : { ok: false, error: result.error, conflicts: result.conflictCount ?? 0 };
  });
}
