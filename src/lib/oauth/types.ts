export type Scope = "read" | "write";
export type TokenLang = "uk" | "en";

export const toLang = (value: unknown): TokenLang => (value === "en" ? "en" : "uk");

/** The known scopes in a space-separated string. Write access includes read access. */
export const parseScopes = (value: string | null | undefined): Scope[] => {
  const asked = new Set((value ?? "").split(/\s+/));
  if (asked.has("write")) return ["read", "write"];
  return asked.has("read") ? ["read"] : [];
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
