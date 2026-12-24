import { z } from "zod";
import { limitByIp } from "@/lib/ai/rate-limit";
import { getUserId, requireSameOrigin } from "@/lib/auth";
import { buildDraft, listDrafts } from "@/lib/import/service";
import { readImportBody, respond, withUser } from "../http";

const Body = z.object({ uploadIds: z.array(z.string().max(80)).min(1).max(30), draftId: z.string().max(80).optional() });

export async function GET() {
  const userId = await getUserId();
  return respond(async () => ({ drafts: userId ? listDrafts(userId) : [] }));
}

/** A draft of files that need no AI: parsed already, or with a saved recipe. */
export async function POST(request: Request) {
  // The origin first, so that another site cannot use up a visitor's share.
  const refused = requireSameOrigin(request) ?? limitByIp(request, "draft", 60, 10 * 60 * 1000);
  if (refused) return refused;
  return withUser(request, async (userId) => buildDraft(userId, Body.parse(await readImportBody(request))));
}
