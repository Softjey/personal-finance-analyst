import { z } from "zod";
import { getUserId, requireSameOrigin, startSession } from "@/lib/auth";
import { limitAddress } from "@/lib/auth/limits";
import { hashPassword } from "@/lib/auth/password";
import { email, newPassword } from "@/lib/auth/schemas";
import { deleteOtherSessions } from "@/lib/auth/session";
import { createAccountUser, EmailTakenError, findByEmail, isAccount } from "@/lib/auth/users";
import { diskFull, diskLow } from "@/lib/http/guard";
import { busy, fail, ok, readAuthBody } from "../http";

const Body = z.object({ email, password: newPassword });

/** A new account. A guest becomes it, keeping its data. */
export async function POST(request: Request) {
  const refused = requireSameOrigin(request) ?? limitAddress(request, "sign-up", 20, 60 * 60 * 1000);
  if (refused) return refused;
  const body = await readAuthBody(request, Body, { email: "invalid_email", password: "weak_password" });
  if (body instanceof Response) return body;
  if (diskLow()) return diskFull();
  const current = await getUserId();
  if (current && isAccount(current)) return fail("already_signed_in", 409);
  // Before the slow hash; creating the account checks again.
  if (findByEmail(body.email)) return fail("email_taken", 409);
  try {
    const passwordHash = await hashPassword(body.password);
    const userId = createAccountUser(current, { email: body.email, passwordHash });
    deleteOtherSessions(userId);
    // Assistants connected while anonymous stay: it is the same person's data.
    await startSession(userId);
    return ok();
  } catch (error) {
    if (error instanceof EmailTakenError) return fail("email_taken", 409);
    return busy(error);
  }
}
