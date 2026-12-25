import { z } from "zod";
import { requireSameOrigin } from "@/lib/auth";
import { limitAddress } from "@/lib/auth/limits";
import { hashPassword } from "@/lib/auth/password";
import { newPassword } from "@/lib/auth/schemas";
import { resetIsValid, resetPassword } from "@/lib/auth/users";
import { busy, fail, ok, readAuthBody } from "../http";

const Body = z.object({ token: z.string().min(1).max(100), password: newPassword });

/** Sets a new password with the token of a reset link. The visitor then signs in with it. */
export async function POST(request: Request) {
  const refused = requireSameOrigin(request) ?? limitAddress(request, "reset", 20);
  if (refused) return refused;
  const body = await readAuthBody(request, Body, { password: "weak_password" });
  if (body instanceof Response) return body;
  try {
    // Checked first, so that made-up tokens do not cost a hash.
    if (!resetIsValid(body.token) || !resetPassword(body.token, await hashPassword(body.password))) {
      return fail("invalid_token", 400);
    }
    return ok();
  } catch (error) {
    return busy(error);
  }
}
