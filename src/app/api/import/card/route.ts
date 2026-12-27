/** The import card of the app's chat: reading it and pressing its buttons. */
import { cardAction } from "@/lib/import/chat/actions";
import { buildCard, runCardAction } from "@/lib/import/chat/card";
import { ImportError } from "@/lib/import/service";
import { requestLang } from "@/lib/i18n/server";
import { readImportBody, withUser } from "../http";

export async function GET(request: Request) {
  const draftId = new URL(request.url).searchParams.get("draftId") ?? "";
  const lang = await requestLang();
  return withUser(request, async (userId) => {
    if (!draftId || draftId.length > 80) throw new ImportError("invalid");
    return (await buildCard(userId, draftId, lang)).card;
  });
}

export async function POST(request: Request) {
  const lang = await requestLang();
  return withUser(request, async (userId) => runCardAction(userId, "chat", lang, cardAction.parse(await readImportBody(request))));
}
