import { z } from "zod";
import { confirmDraft } from "@/lib/import/service";
import { readImportBody, withUser, type IdParams } from "../../../http";

const body = z.object({ revision: z.string().max(80) });

/** The only way an import is committed: the user's button in the app. */
export async function POST(request: Request, { params }: IdParams) {
  const { id } = await params;
  return withUser(request, async (userId) => confirmDraft(request, userId, id, body.parse(await readImportBody(request)).revision));
}
