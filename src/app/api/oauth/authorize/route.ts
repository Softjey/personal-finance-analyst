import { requireAccountId, requireSameOrigin } from "@/lib/auth";
import { authorizationRedirect, parseAuthorization } from "@/lib/oauth/authorize";
import { oauthErrorResponse, readForm } from "@/lib/oauth/http";
import { createCode } from "@/lib/oauth/tokens";
import { ACCESS_LEVELS, scopesOf, toLang } from "@/lib/oauth/types";
import { requestBaseUrl } from "@/lib/oauth/urls";
import { limitWrites } from "@/lib/http/guard";

const redirect = (location: string) =>
  new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } });

/** The consent form. Everything in it is checked again; the user comes only from the session. */
export async function POST(request: Request) {
  const refused = requireSameOrigin(request) ?? limitWrites(request);
  if (refused) return refused;
  try {
    const form = await readForm(request);
    const base = requestBaseUrl(request);
    const query = new URLSearchParams(form);
    // `scope` in the form is the request's; `access` is what the user picked.
    const parsed = parseAuthorization(query, base);
    // The page explains what is wrong.
    if (!("request" in parsed)) return redirect(`/oauth/authorize?${query}`);
    const { request: authorization } = parsed;
    if (form.get("decision") !== "allow") {
      return redirect(authorizationRedirect(authorization, base, { error: "access_denied" }));
    }
    const userId = await requireAccountId();
    if (userId instanceof Response) return userId;
    // Never more than the app asked for.
    const picked = ACCESS_LEVELS.find((level) => level === form.get("access")) ?? "read";
    const code = createCode({
      userId,
      clientId: authorization.client.clientId,
      scopes: scopesOf(picked).filter((scope) => authorization.scopes.includes(scope)),
      lang: toLang(form.get("lang")),
      codeChallenge: authorization.codeChallenge,
      redirectUri: authorization.redirectUri,
      resource: authorization.resource,
    });
    return redirect(authorizationRedirect(authorization, base, { code }));
  } catch (error) {
    return oauthErrorResponse(error);
  }
}
