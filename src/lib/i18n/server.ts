/** The language of the current request, so the first paint is already in it. */
import { cookies, headers } from "next/headers";
import { detectLang, LANG_COOKIE } from "./detect";
import type { Lang } from "./types";

export const requestLang = async (): Promise<Lang> =>
  detectLang((await cookies()).get(LANG_COOKIE)?.value, (await headers()).get("accept-language"));
