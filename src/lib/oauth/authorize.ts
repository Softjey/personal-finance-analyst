/** Validation of an authorization request, shared by the consent page and its form handler. */
import { getClient, matchesRedirect, type OAuthClient } from "./clients";
import { CODE_CHALLENGE } from "./tokens";
import { ACCESS_LEVELS, parseScopes, type Scope } from "./types";
import { isOwnResource, resourceUrl } from "./urls";

export const AUTHORIZE_PARAMS = [
  "response_type",
  "client_id",
  "redirect_uri",
  "scope",
  "state",
  "code_challenge",
  "code_challenge_method",
  "resource",
] as const;

export interface AuthorizationRequest {
  client: OAuthClient;
  redirectUri: string;
  state: string | null;
  /** What the app asked for; both when it named nothing. */
  scopes: Scope[];
  codeChallenge: string;
  resource: string;
  /** The parameters to carry through the consent form. */
  params: [string, string][];
}

export type AuthorizationProblem = "unknown_client" | "bad_redirect" | "bad_request";

/**
 * Invalid requests are explained on our own page and never redirected: anyone can register a client,
 * so an automatic redirect would make this server an open redirector.
 */
export const parseAuthorization = (
  query: URLSearchParams,
  base: string
): { request: AuthorizationRequest } | { problem: AuthorizationProblem } => {
  if (AUTHORIZE_PARAMS.some((name) => query.getAll(name).length > 1)) return { problem: "bad_request" };
  const client = getClient(query.get("client_id") ?? "");
  if (!client) return { problem: "unknown_client" };
  const redirectUri = query.get("redirect_uri") ?? "";
  if (!matchesRedirect(client.redirectUris, redirectUri)) return { problem: "bad_redirect" };

  const state = query.get("state");
  const codeChallenge = query.get("code_challenge") ?? "";
  const resource = query.get("resource");
  if (
    query.get("response_type") !== "code" ||
    query.get("code_challenge_method") !== "S256" ||
    !CODE_CHALLENGE.test(codeChallenge) ||
    (resource !== null && !isOwnResource(resource, base)) ||
    (state?.length ?? 0) > 2000
  ) {
    return { problem: "bad_request" };
  }
  const asked = parseScopes(query.get("scope"));
  return {
    request: {
      client,
      redirectUri,
      state,
      scopes: asked.length ? asked : [...ACCESS_LEVELS],
      codeChallenge,
      resource: resourceUrl(base),
      params: AUTHORIZE_PARAMS.flatMap((name) => {
        const value = query.get(name);
        return value === null ? [] : [[name, value] as [string, string]];
      }),
    },
  };
};

/** The redirect back to the app, with `state` and `iss` (RFC 9207). */
export const authorizationRedirect = (
  request: Pick<AuthorizationRequest, "redirectUri" | "state">,
  base: string,
  result: { code: string } | { error: string }
): string => {
  const url = new URL(request.redirectUri);
  for (const [name, value] of Object.entries(result)) url.searchParams.set(name, value);
  if (request.state !== null) url.searchParams.set("state", request.state);
  url.searchParams.set("iss", base);
  return url.href;
};
