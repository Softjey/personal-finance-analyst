import { getUserId } from "@/lib/auth";
import { listMemory } from "@/lib/personal/store";

/**
 * The notes the assistants read, without the rest of what GET /api/personal gathers. Adding, editing
 * and deleting go through POST /api/personal (`memory.add`, `memory.update`, `memory.delete`).
 */
export async function GET() {
  const userId = await getUserId();
  return Response.json({ memory: userId ? listMemory(userId) : [] }, { headers: { "Cache-Control": "no-store" } });
}
