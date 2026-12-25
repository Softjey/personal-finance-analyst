/** Shared by the import routes: who is asking, and errors as stable codes. */
import { ZodError } from "zod";
import { getUserId, requireAccountId, requireSameOrigin } from "@/lib/auth";
import { readJson, TOO_LARGE } from "@/lib/http/body";
import { limitWrites } from "@/lib/http/guard";
import { ImportError, type ImportErrorCode } from "@/lib/import/service";

const STATUS: Record<ImportErrorCode, number> = {
  not_found: 404,
  needs_parser: 422,
  busy: 503,
  invalid: 400,
  too_large: 413,
  too_many_drafts: 409,
  not_a_draft: 409,
  unresolved: 409,
  changed: 409,
  forbidden: 403,
};

export const fail = (code: ImportErrorCode, details?: Record<string, unknown>): Response =>
  Response.json({ error: code, ...details }, { status: STATUS[code] });

/** Messages of unexpected errors may quote financial data, so they never leave this function. */
export const respond = async (work: () => Promise<unknown>): Promise<Response> => {
  try {
    return Response.json(await work(), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof ImportError) return fail(error.code, error.details);
    if (error instanceof ZodError) return fail("invalid");
    console.error("import route failed:", error instanceof Error ? error.name : "unknown");
    return Response.json({ error: "internal" }, { status: 500 });
  }
};

/**
 * For routes over existing data. Writing needs the same origin and an account; reading works for
 * guests too, with the session user.
 */
export const withUser = async (request: Request, work: (userId: string) => Promise<unknown>): Promise<Response> => {
  if (request.method !== "GET") {
    const refused = requireSameOrigin(request) ?? limitWrites(request);
    if (refused) return refused;
    const account = await requireAccountId();
    return account instanceof Response ? account : respond(() => work(account));
  }
  const userId = await getUserId();
  // No session (expired, signed out, cleared cookies) is not the same as a missing draft.
  return userId ? respond(() => work(userId)) : Response.json({ error: "signed_out" }, { status: 401 });
};

/** The JSON body of an import route, held to the shared limit. */
export const readImportBody = async (request: Request): Promise<unknown> => {
  const body = await readJson(request);
  if (body === TOO_LARGE) throw new ImportError("too_large");
  return body;
};

export type IdParams = { params: Promise<{ id: string }> };
