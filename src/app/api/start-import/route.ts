import { getUserId } from "@/lib/auth";
import { importStatus } from "@/lib/import/status";

/**
 * What the import page watches while the person's own assistant works: the waiting files, the
 * drafts, the past imports and the connected assistants. Only the session's own data.
 */
export async function GET() {
  const userId = await getUserId();
  const headers = { "cache-control": "no-store" };
  if (!userId) return Response.json({ error: "signed_out" }, { status: 401, headers });
  try {
    return Response.json(importStatus(userId), { headers });
  } catch (error) {
    console.error("import status failed:", error instanceof Error ? error.name : "unknown");
    return Response.json({ error: "internal" }, { status: 500, headers });
  }
}
