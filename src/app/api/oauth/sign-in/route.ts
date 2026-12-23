import { findUserByAccessKey, requireSameOrigin, startSession } from "@/lib/auth";
import { limited, oauthErrorResponse, readForm } from "@/lib/oauth/http";

const redirect = (location: string) => new Response(null, { status: 303, headers: { Location: location } });

/** Only back to the two pages that show the form; never to an address from outside. */
const returnPath = (value: string | null): string =>
  value === "/connect" || value?.startsWith("/oauth/authorize?") ? value : "/connect";

/** Signs in with an access key, so that someone on a new browser can connect their own data. */
export async function POST(request: Request) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  try {
    const form = await readForm(request);
    const back = new URL(returnPath(form.get("return_to")), "http://local");
    const fail = (error: "key" | "limit") => {
      back.searchParams.set("error", error);
      return redirect(`${back.pathname}${back.search}`);
    };
    if (limited(request, "access-key", 10, 15 * 60 * 1000)) return fail("limit");
    const userId = findUserByAccessKey(form.get("access_key") ?? "");
    if (!userId) return fail("key");
    await startSession(userId);
    back.searchParams.delete("error");
    return redirect(`${back.pathname}${back.search}`);
  } catch (error) {
    return oauthErrorResponse(error);
  }
}
