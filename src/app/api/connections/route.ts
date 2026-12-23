import { z } from "zod";
import { rateLimit } from "@/lib/ai";
import { getUserId, requireSameOrigin } from "@/lib/auth";
import { cleanName } from "@/lib/oauth/clients";
import { readBody } from "@/lib/oauth/http";
import { createPersonalToken, revokeConnection } from "@/lib/oauth/tokens";
import { OAuthError } from "@/lib/oauth/types";

const NewToken = z.object({ label: z.string().max(200), write: z.boolean(), lang: z.enum(["uk", "en"]) });
const Revoke = z.object({ id: z.string().min(1).max(100) });

const error = (code: string, status: number) => Response.json({ error: code }, { status });

/** The JSON body, or null when it is broken or too large: route handlers have no size limit of their own. */
const readJson = async (request: Request): Promise<unknown> => {
  try {
    return JSON.parse((await readBody(request, 4 * 1024)) ?? "");
  } catch {
    return null;
  }
};

/** Creates a personal token for the signed-in user. It never creates an account. */
export async function POST(request: Request) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  const userId = await getUserId();
  if (!userId) return error("no_session", 401);
  const body = NewToken.safeParse(await readJson(request));
  if (!body.success) return error("invalid_body", 400);
  if (!rateLimit(`token-create:${userId}`, 30, 60 * 60 * 1000, { userId }).ok) return error("rate_limited", 429);
  try {
    const created = createPersonalToken({
      userId,
      scopes: body.data.write ? ["read", "write"] : ["read"],
      lang: body.data.lang,
      label: cleanName(body.data.label) || "Token",
    });
    return Response.json(created, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (failure) {
    if (failure instanceof OAuthError) return error(failure.code, failure.status);
    throw failure;
  }
}

/** Revokes one connection or token of the signed-in user. */
export async function DELETE(request: Request) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  const userId = await getUserId();
  if (!userId) return error("no_session", 401);
  const body = Revoke.safeParse(await readJson(request));
  if (!body.success) return error("invalid_body", 400);
  revokeConnection(userId, body.data.id);
  return Response.json({ ok: true });
}
