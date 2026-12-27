import { z } from "zod";
import { requireAccountId, requireSameOrigin } from "@/lib/auth";
import { readJson, TOO_LARGE, tooLarge } from "@/lib/http/body";
import { limitWrites } from "@/lib/http/guard";
import { LANGS, translate } from "@/lib/i18n";
import { eraseData } from "@/lib/settings/account";

/** The word the dialog asks to type, in whichever language the page is. */
const Body = z.strictObject({
  confirm: z.string().refine((value) => LANGS.some((lang) => value.trim().toUpperCase() === translate(lang, "settings.delete.word"))),
});

/** «Видалити всі дані»: everything of the account's user, but not the account. It cannot be undone. */
export async function DELETE(request: Request) {
  const refused = requireSameOrigin(request) ?? limitWrites(request);
  if (refused) return refused;
  const userId = await requireAccountId();
  if (userId instanceof Response) return userId;
  const raw = await readJson(request);
  if (raw === TOO_LARGE) return tooLarge();
  if (!Body.safeParse(raw).success) return Response.json({ error: "invalid_body" }, { status: 400 });
  eraseData(userId);
  return Response.json({ ok: true });
}
