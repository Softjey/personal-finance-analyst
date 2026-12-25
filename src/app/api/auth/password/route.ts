import { cookies } from "next/headers";
import { z } from "zod";
import { requireAccountId, requireSameOrigin, SESSION_COOKIE } from "@/lib/auth";
import { limitAddress, limitEmail } from "@/lib/auth/limits";
import { hashPassword, PASSWORD_MAX, verifyPassword } from "@/lib/auth/password";
import { newPassword } from "@/lib/auth/schemas";
import { findUser, setPassword } from "@/lib/auth/users";
import { busy, fail, ok, readAuthBody } from "../http";

const Body = z.object({ current: z.string().max(PASSWORD_MAX).optional(), password: newPassword });

/** Changes the password, or sets the first one of a Google account. */
export async function POST(request: Request) {
  const refused = requireSameOrigin(request) ?? limitAddress(request, "password", 30);
  if (refused) return refused;
  const userId = await requireAccountId();
  if (userId instanceof Response) return userId;
  const body = await readAuthBody(request, Body, { password: "weak_password" });
  if (body instanceof Response) return body;
  const limited = limitEmail(userId, "password-user", 10);
  if (limited) return limited;
  try {
    const stored = findUser(userId)!.passwordHash;
    // Not 401: the visitor is signed in, only the typed password is wrong.
    if (stored && !(await verifyPassword(body.current ?? "", stored))) return fail("wrong_password", 403);
    setPassword(userId, await hashPassword(body.password), (await cookies()).get(SESSION_COOKIE)?.value);
    return ok();
  } catch (error) {
    return busy(error);
  }
}
