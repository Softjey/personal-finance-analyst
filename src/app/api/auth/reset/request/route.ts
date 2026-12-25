import { LANGS } from "@/lib/i18n/detect";
import { z } from "zod";
import { requireSameOrigin } from "@/lib/auth";
import { limitAddress, limitEmail } from "@/lib/auth/limits";
import { resetAvailable, sendResetEmail } from "@/lib/auth/reset-email";
import { email } from "@/lib/auth/schemas";
import { createReset, findByEmail } from "@/lib/auth/users";
import { requestBaseUrl } from "@/lib/oauth/urls";
import { fail, ok, readAuthBody } from "../../http";

const Body = z.object({ email, lang: z.enum(LANGS) });

/** Mails a reset link. The answer is the same whether or not the email has an account. */
export async function POST(request: Request) {
  const refused = requireSameOrigin(request) ?? limitAddress(request, "reset-request", 10, 60 * 60 * 1000);
  if (refused) return refused;
  if (!resetAvailable()) return fail("reset_unavailable", 404);
  const body = await readAuthBody(request, Body, { email: "invalid_email" });
  if (body instanceof Response) return body;
  const limited = limitEmail(body.email, "reset-email", 3, 60 * 60 * 1000);
  if (limited) return limited;
  const user = findByEmail(body.email);
  if (user) {
    // The token goes after "#", which browsers never send to a server, so it stays out of logs.
    const link = `${requestBaseUrl(request)}/sign-in#reset=${createReset(user.id)}`;
    // Not awaited: the time to answer must not tell whether there is an account.
    void sendResetEmail(body.email, link, body.lang).catch((error: unknown) =>
      console.error("password reset mail failed:", error instanceof Error ? error.message : typeof error)
    );
  }
  return ok();
}
