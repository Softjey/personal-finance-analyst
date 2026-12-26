import type { Lang } from "@/lib/i18n/types";

/** What a connection may do, each level including the ones before it. */
export const ACCESS_LEVELS = ["read", "write", "full"] as const;
export type Scope = (typeof ACCESS_LEVELS)[number];
export type TokenLang = Lang;

export { toLang } from "@/lib/i18n/detect";

export const scopesOf = (level: Scope): Scope[] => ACCESS_LEVELS.slice(0, ACCESS_LEVELS.indexOf(level) + 1);

export const levelOf = (scopes: readonly Scope[]): Scope =>
  [...ACCESS_LEVELS].reverse().find((level) => scopes.includes(level)) ?? "read";

/** The known scopes in a space-separated string, with everything they include. */
export const parseScopes = (value: string | null | undefined): Scope[] => {
  const asked = new Set((value ?? "").split(/\s+/));
  const top = [...ACCESS_LEVELS].reverse().find((level) => asked.has(level));
  return top ? scopesOf(top) : [];
};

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
