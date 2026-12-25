import type { z } from "zod";
import { BusyError } from "@/lib/auth/password";
import { readJson, TOO_LARGE, tooLarge } from "@/lib/http/body";

export const fail = (error: string, status: number): Response => Response.json({ error }, { status });

export const ok = (): Response => Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });

/** The validated body, or the response that refuses it; `invalid` names the first field at fault. */
export const readAuthBody = async <S extends z.ZodType>(
  request: Request,
  schema: S,
  invalid: Record<string, string> = {}
): Promise<z.output<S> | Response> => {
  const raw = await readJson(request);
  if (raw === TOO_LARGE) return tooLarge();
  const body = schema.safeParse(raw);
  if (body.success) return body.data;
  const field = body.error.issues[0]?.path[0];
  return fail((typeof field === "string" && invalid[field]) || "invalid_body", 400);
};

/** Password hashing has a small number of places; over them the visitor is asked to try again. */
export const busy = (error: unknown): Response => {
  if (error instanceof BusyError) return fail("busy", 503);
  throw error;
};
