import { undoImport } from "@/lib/import/service";
import { withUser, type IdParams } from "../../../http";

export async function POST(request: Request, { params }: IdParams) {
  const { id } = await params;
  return withUser(request, async (userId) => undoImport(userId, id));
}
