import { getUserId } from "@/lib/auth";
import { getDraftSummary, listDrafts, listUploads } from "@/lib/import/service";
import { listConnections } from "@/lib/oauth/tokens";

/**
 * What the import page watches while the person's own assistant works: the waiting files, the
 * drafts and the connected assistants. Only the session's own data.
 */
export async function GET() {
  const userId = await getUserId();
  const headers = { "cache-control": "no-store" };
  if (!userId) return Response.json({ error: "signed_out" }, { status: 401, headers });
  try {
    const drafts = listDrafts(userId);
    const newest = drafts[0] ? await getDraftSummary(userId, drafts[0].id) : null;
    return Response.json(
      {
        uploads: listUploads(userId).map(({ id, name, rowCount }) => ({ id, name, rowCount })),
        drafts: drafts.map(({ id, files }) => ({ id, files })),
        // Only what blocks saving or asks the person something, in the newest draft.
        questions: newest ? newest.questions.accounts.length + newest.questions.duplicates + newest.questions.transfers : 0,
        connections: listConnections(userId).map(({ assistant, lastUsedAt }) => ({ assistant, lastUsedAt })),
      },
      { headers }
    );
  } catch (error) {
    console.error("import status failed:", error instanceof Error ? error.name : "unknown");
    return Response.json({ error: "internal" }, { status: 500, headers });
  }
}
