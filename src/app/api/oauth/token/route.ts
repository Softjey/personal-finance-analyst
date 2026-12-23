import { getClient } from "@/lib/oauth/clients";
import { json, limited, oauthErrorResponse, preflight, readForm } from "@/lib/oauth/http";
import { exchangeCode, refreshTokens } from "@/lib/oauth/tokens";
import { OAuthError } from "@/lib/oauth/types";
import { isOwnResource, requestBaseUrl } from "@/lib/oauth/urls";

export const OPTIONS = preflight;

export async function POST(request: Request) {
  try {
    const blocked = limited(request, "oauth-token", 1200, 60 * 1000);
    if (blocked) return blocked;
    const form = await readForm(request);
    const required = (name: string): string => {
      const value = form.get(name);
      if (!value) throw new OAuthError("invalid_request", `Missing ${name}.`);
      return value;
    };
    const resource = form.get("resource");
    if (resource !== null && !isOwnResource(resource, requestBaseUrl(request))) {
      throw new OAuthError("invalid_target", "Unknown resource.");
    }
    const grantType = required("grant_type");
    // `invalid_client` tells the app to register again instead of retrying with a forgotten id.
    const clientId = form.get("client_id");
    if (clientId && !getClient(clientId)) throw new OAuthError("invalid_client", "Unknown client. Register again.");
    if (grantType === "authorization_code") {
      return json(
        exchangeCode({
          code: required("code"),
          clientId: required("client_id"),
          redirectUri: required("redirect_uri"),
          codeVerifier: required("code_verifier"),
        })
      );
    }
    if (grantType === "refresh_token") {
      return json(
        refreshTokens({ refreshToken: required("refresh_token"), clientId: required("client_id"), scope: form.get("scope") })
      );
    }
    throw new OAuthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
  } catch (error) {
    return oauthErrorResponse(error);
  }
}
