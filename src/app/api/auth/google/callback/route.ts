import { cookies } from "next/headers";
import { getUserId, signInTo, startSession } from "@/lib/auth";
import { exchangeCode, GOOGLE_CALLBACK_PATH, googleConfig, type GoogleIdentity } from "@/lib/auth/google";
import { limitAddress } from "@/lib/auth/limits";
import { safeNext } from "@/lib/auth/next";
import { resetAvailable } from "@/lib/auth/reset-email";
import { deleteOtherSessions } from "@/lib/auth/session";
import { createAccountUser, findByEmail, findByGoogle, findUser, linkGoogle } from "@/lib/auth/users";
import { diskLow } from "@/lib/http/guard";
import { eraseAccount } from "@/lib/settings/account";
import { requestBaseUrl } from "@/lib/oauth/urls";
import { FLOW_COOKIE, redirect, type Flow } from "../flow";

const readFlow = (value: string | undefined): Flow | null => {
  try {
    const flow = JSON.parse(Buffer.from(value ?? "", "base64url").toString("utf8")) as Flow;
    return typeof flow.state === "string" && typeof flow.nonce === "string" && typeof flow.verifier === "string" ? flow : null;
  } catch {
    return null;
  }
};

const failed = (error: string, next: string) => redirect(`/sign-in?${new URLSearchParams({ error, next })}`);

const link = async (userId: string, identity: GoogleIdentity): Promise<Response> => {
  if ((await getUserId()) !== userId) return failed("google_failed", "/settings");
  const owner = findByGoogle(identity.sub);
  if (owner && owner.id !== userId) return redirect("/settings?google=taken");
  linkGoogle(userId, identity.sub, identity.email);
  return redirect("/settings?google=linked");
};

const signIn = async (identity: GoogleIdentity, flow: Flow, next: string): Promise<Response> => {
  let user = findByGoogle(identity.sub);
  if (!user) {
    user = findByEmail(identity.email);
    // Whoever signed up with this address never proved it was theirs: do not join them silently.
    if (user && !user.emailVerified) {
      // A reset link keeps the data, so it is the way when mail works. Without it, Google's proof of
      // the address would leave its owner locked out for good: they may start over. Nothing of the
      // old account is shown to them, as it may be a stranger's who mistyped their own address.
      if (!flow.replace || resetAvailable() || diskLow()) return failed("google_email_taken", next);
      eraseAccount(user.id);
      user = null;
    }
  }
  if (user) {
    if ((await signInTo(user.id, flow.discard)) !== "ok") return failed("guest_data", next);
    if (!findUser(user.id)?.googleSub) linkGoogle(user.id, identity.sub, identity.email);
    return redirect(next);
  }
  if (diskLow()) return failed("google_failed", next);
  const userId = createAccountUser(await getUserId(), {
    email: identity.email,
    googleSub: identity.sub,
    emailVerified: true,
  });
  deleteOtherSessions(userId);
  await startSession(userId);
  return redirect(next);
};

/** Google sends the visitor back here. `state` must match the cookie this browser got when it left. */
export async function GET(request: Request) {
  if (limitAddress(request, "google-callback", 30)) return redirect("/sign-in?error=limit");
  const config = googleConfig();
  const store = await cookies();
  const flow = readFlow(store.get(FLOW_COOKIE)?.value);
  const query = new URL(request.url).searchParams;
  if (!config || !flow || query.get("state") !== flow.state) return failed("google_failed", "/");
  // One attempt per flow.
  store.delete(FLOW_COOKIE);
  const next = safeNext(flow.next);
  const code = query.get("code");
  // No code: the visitor cancelled at Google.
  if (!code) return flow.link ? redirect("/settings") : redirect(`/sign-in?${new URLSearchParams({ next })}`);
  try {
    const identity = await exchangeCode(config, {
      code,
      redirectUri: `${requestBaseUrl(request)}${GOOGLE_CALLBACK_PATH}`,
      verifier: flow.verifier,
      nonce: flow.nonce,
    });
    if (!identity) return failed("google_failed", next);
    return flow.link ? await link(flow.link, identity) : await signIn(identity, flow, next);
  } catch (error) {
    // Only the type: the message could quote the answer of the token endpoint.
    console.error("google sign-in failed:", error instanceof Error ? error.name : typeof error);
    return failed("google_failed", next);
  }
}
