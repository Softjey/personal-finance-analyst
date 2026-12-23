import { confirmDraft } from "@/lib/import/service";
import { withUser, type IdParams } from "../../../http";

/** The only way an import is committed: the user's button in the app. */
export async function POST(request: Request, { params }: IdParams) {
  const { id } = await params;
  return withUser(request, (userId) => confirmDraft(request, userId, id));
}
