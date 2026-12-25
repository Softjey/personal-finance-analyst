import { z } from "zod";
import { requireSameOrigin, signInTo } from "@/lib/auth";
import { limitAddress, limitEmail } from "@/lib/auth/limits";
import { PASSWORD_MAX, verifyPassword } from "@/lib/auth/password";
import { email } from "@/lib/auth/schemas";
import { findByEmail } from "@/lib/auth/users";
import { busy, fail, ok, readAuthBody } from "../http";

const Body = z.object({ email, password: z.string().min(1).max(PASSWORD_MAX), discardGuest: z.boolean().optional() });

export async function POST(request: Request) {
  const refused = requireSameOrigin(request) ?? limitAddress(request, "sign-in", 30);
  if (refused) return refused;
  const body = await readAuthBody(request, Body, { email: "invalid_email" });
  if (body instanceof Response) return body;
  const limited = limitEmail(body.email, "sign-in-email", 10);
  if (limited) return limited;
  try {
    const user = findByEmail(body.email);
    // One answer for an unknown email, a wrong password and an account without a password.
    if (!(await verifyPassword(body.password, user?.passwordHash ?? null)) || !user) return fail("wrong_credentials", 401);
    const result = await signInTo(user.id, body.discardGuest);
    return result === "ok" ? ok() : fail(result, 409);
  } catch (error) {
    return busy(error);
  }
}
