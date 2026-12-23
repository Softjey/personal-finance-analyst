import { deleteUpload, ImportError } from "@/lib/import/service";
import { withUser, type IdParams } from "../../http";

export async function DELETE(request: Request, { params }: IdParams) {
  const { id } = await params;
  return withUser(request, async (userId) => {
    if (!deleteUpload(userId, id)) throw new ImportError("not_found");
    return { ok: true };
  });
}
