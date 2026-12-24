import { z } from "zod";
import { discardDraft, draftEditsSchema, getDraft, PAGE_FILTERS, updateDraft } from "@/lib/import/service";
import { readImportBody, withUser, type IdParams } from "../../http";

const Query = z.object({
  offset: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).optional(),
  filter: z.enum(PAGE_FILTERS).optional(),
  account: z.string().max(80).optional(),
  search: z.string().max(100).optional(),
});

/** `?offset&limit&filter&account&search`: the summary and one page of rows. */
export async function GET(request: Request, { params }: IdParams) {
  const { id } = await params;
  return withUser(request, (userId) => getDraft(userId, id, Query.parse(Object.fromEntries(new URL(request.url).searchParams))));
}

/** `{ edits: [...] }`, see `draftEditSchema`. */
export async function PATCH(request: Request, { params }: IdParams) {
  const { id } = await params;
  return withUser(request, async (userId) => {
    const body = z.object({ edits: draftEditsSchema }).parse(await readImportBody(request));
    return updateDraft(userId, id, body.edits);
  });
}

export async function DELETE(request: Request, { params }: IdParams) {
  const { id } = await params;
  return withUser(request, async (userId) => {
    discardDraft(userId, id);
    return { ok: true };
  });
}
