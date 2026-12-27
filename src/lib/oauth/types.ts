import type { Lang } from "@/lib/i18n/types";

export type TokenLang = Lang;

export { toLang } from "@/lib/i18n/detect";

/** An RFC 6749 error: `code` is shown to the client, so it never carries internals. */
export class OAuthError extends Error {
  constructor(
    readonly code: string,
    readonly description: string,
    readonly status = 400
  ) {
    super(description);
  }
}
