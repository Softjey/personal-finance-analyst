import { cookies } from "next/headers";
import { cookieOptions, createSecret, getUserId, requireSameOrigin } from "@/lib/auth";
import { authorizationUrl, GOOGLE_CALLBACK_PATH, googleConfig } from "@/lib/auth/google";
import { limitAddress, limitEmail } from "@/lib/auth/limits";
import { safeNext } from "@/lib/auth/next";
import { BusyError, PASSWORD_MAX, verifyPassword } from "@/lib/auth/password";
import { findUser } from "@/lib/auth/users";
import { readBody } from "@/lib/http/body";
import { requestBaseUrl } from "@/lib/oauth/urls";
import { FLOW_COOKIE, FLOW_SECONDS, redirect, type Flow } from "./flow";

/**
 * Leaves for Google. A form post, not a link, so that no other site can start it for a visitor.
 * Fields: `next`, `discard`, `replace`, and to link Google to the signed-in account `link` with its `password`.
 */
export async function POST(request: Request) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  if (limitAddress(request, "google", 30)) return redirect("/sign-in?error=limit");
  const config = googleConfig();
  if (!config) return redirect("/sign-in");
  const body = await readBody(request, 16 * 1024);
  const form = new URLSearchParams(body ?? "");

  let link: string | null = null;
  if (form.has("link")) {
    const userId = await getUserId();
    const user = userId ? findUser(userId) : null;
    if (!user?.email) return redirect("/sign-in?next=/settings");
    // A borrowed session must not be enough to add a second way into the account.
    if (user.passwordHash) {
      if (limitEmail(user.id, "password-user", 10)) return redirect("/settings?google=limit");
      const password = (form.get("password") ?? "").slice(0, PASSWORD_MAX);
      try {
        if (!(await verifyPassword(password, user.passwordHash))) return redirect("/settings?google=password");
      } catch (error) {
        if (error instanceof BusyError) return redirect("/settings?google=busy");
        throw error;
      }
    }
    link = user.id;
  }

  const flow: Flow = {
    state: createSecret(16),
    nonce: createSecret(16),
    verifier: createSecret(32),
    next: safeNext(form.get("next")),
    link,
    discard: form.get("discard") === "1",
    replace: form.get("replace") === "1",
  };
  (await cookies()).set(FLOW_COOKIE, Buffer.from(JSON.stringify(flow)).toString("base64url"), cookieOptions(FLOW_SECONDS));
  const redirectUri = `${requestBaseUrl(request)}${GOOGLE_CALLBACK_PATH}`;
  return redirect(authorizationUrl(config, { redirectUri, ...flow }));
}
