/** Shared shape of the routes that change data: origin check, validated JSON, errors without detail. */
import type { z } from "zod";
import { requireAccountId, requireSameOrigin } from "@/lib/auth";
import { readJson, TOO_LARGE, tooLarge } from "@/lib/http/body";
import { limitWrites } from "@/lib/http/guard";
import { PersonalError } from "@/lib/personal/store";
import { EditError } from "./edit";

const STATUS = { not_found: 404, demo_data: 409, limit: 409, invalid: 400, duplicate: 409, protected: 409 };

export const mutate = async <S extends z.ZodType>(
  request: Request,
  schema: S | null,
  run: (body: z.output<S>, userId: string) => Promise<object>
): Promise<Response> => {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  const limited = limitWrites(request);
  if (limited) return limited;
  const userId = await requireAccountId();
  if (userId instanceof Response) return userId;
  const raw = schema ? await readJson(request) : null;
  if (raw === TOO_LARGE) return tooLarge();
  const body = schema?.safeParse(raw);
  if (body && !body.success) return Response.json({ error: "invalid_body" }, { status: 400 });
  try {
    return Response.json({ ok: true, ...(await run(body?.data as z.output<S>, userId)) });
  } catch (error) {
    if (error instanceof EditError || error instanceof PersonalError) return Response.json({ error: error.code }, { status: STATUS[error.code] });
    // Never log or echo the error: it can carry financial data.
    return Response.json({ error: "failed" }, { status: 500 });
  }
};
