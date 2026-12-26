import { LANGS } from "@/lib/i18n/detect";
import { z } from "zod";
import { rateLimit } from "@/lib/ai";
import { getUserId, requireAccountId, requireSameOrigin, signInRequired } from "@/lib/auth";
import { cleanName } from "@/lib/oauth/clients";
import { readJson, TOO_LARGE, tooLarge } from "@/lib/http/body";
import { createPersonalToken, revokeConnection } from "@/lib/oauth/tokens";
import { ACCESS_LEVELS, OAuthError, scopesOf } from "@/lib/oauth/types";
import { limitWrites } from "@/lib/http/guard";

const NewToken = z.object({ label: z.string().max(200), access: z.enum(ACCESS_LEVELS), lang: z.enum(LANGS) });
const Revoke = z.object({ id: z.string().min(1).max(100) });

const error = (code: string, status: number) => Response.json({ error: code }, { status });

/** Creates a personal token for the signed-in account. */
export async function POST(request: Request) {
  const refused = requireSameOrigin(request) ?? limitWrites(request);
  if (refused) return refused;
  const userId = await requireAccountId();
  if (userId instanceof Response) return userId;
  const raw = await readJson(request);
  if (raw === TOO_LARGE) return tooLarge();
  const body = NewToken.safeParse(raw);
  if (!body.success) return error("invalid_body", 400);
  if (!rateLimit(`token-create:${userId}`, 30, 60 * 60 * 1000, { userId }).ok) return error("rate_limited", 429);
  try {
    const created = createPersonalToken({
      userId,
      scopes: scopesOf(body.data.access),
      lang: body.data.lang,
      label: cleanName(body.data.label) || "Token",
    });
    return Response.json(created, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (failure) {
    if (failure instanceof OAuthError) return error(failure.code, failure.status);
    throw failure;
  }
}

/** Revokes one connection or token. Guests too: some connected an assistant before accounts existed. */
export async function DELETE(request: Request) {
  const refused = requireSameOrigin(request) ?? limitWrites(request);
  if (refused) return refused;
  const userId = await getUserId();
  if (!userId) return signInRequired();
  const raw = await readJson(request);
  if (raw === TOO_LARGE) return tooLarge();
  const body = Revoke.safeParse(raw);
  if (!body.success) return error("invalid_body", 400);
  revokeConnection(userId, body.data.id);
  return Response.json({ ok: true });
}
