/**
 * Sign in with Google: OpenID Connect authorization code flow with PKCE, without a library.
 * https://developers.google.com/identity/openid-connect/openid-connect
 *
 * The ID token's signature is not checked: it comes straight from Google's token endpoint over TLS in
 * exchange for our client secret, which OpenID Connect Core 3.1.3.7 accepts instead. An ID token from
 * anywhere else (a browser, say) must never be passed to `readIdToken`.
 */
import { createHash } from "node:crypto";
import { z } from "zod";

export const GOOGLE_CALLBACK_PATH = "/api/auth/google/callback";

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  issuers: string[];
}

/** Null when not configured. GOOGLE_TEST_ISSUER points at a fake one, never in production. */
export const googleConfig = (): GoogleConfig | null => {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  const fake = process.env.NODE_ENV === "production" ? undefined : process.env.GOOGLE_TEST_ISSUER?.trim();
  return {
    clientId,
    clientSecret,
    authorizationEndpoint: fake ? `${fake}/auth` : "https://accounts.google.com/o/oauth2/v2/auth",
    tokenEndpoint: fake ? `${fake}/token` : "https://oauth2.googleapis.com/token",
    issuers: fake ? [fake] : ["https://accounts.google.com", "accounts.google.com"],
  };
};

export const authorizationUrl = (
  config: GoogleConfig,
  { redirectUri, state, nonce, verifier }: { redirectUri: string; state: string; nonce: string; verifier: string }
): string => {
  const url = new URL(config.authorizationEndpoint);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: config.clientId,
    redirect_uri: redirectUri,
    scope: "openid email",
    state,
    nonce,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return url.href;
};

export interface GoogleIdentity {
  sub: string;
  email: string;
}

const Claims = z.object({
  iss: z.string(),
  aud: z.string(),
  exp: z.number(),
  nonce: z.string(),
  sub: z.string().min(1).max(255),
  email: z.string().max(254).pipe(z.email()),
  // Only a verified address may stand for an account.
  email_verified: z.literal(true),
});

export const readIdToken = (config: GoogleConfig, idToken: string, nonce: string, now = Date.now()): GoogleIdentity | null => {
  try {
    const claims = Claims.parse(JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8")));
    if (!config.issuers.includes(claims.iss) || claims.aud !== config.clientId) return null;
    if (claims.exp * 1000 <= now || claims.nonce !== nonce) return null;
    return { sub: claims.sub, email: claims.email.toLowerCase() };
  } catch {
    return null;
  }
};

/** Exchanges the code for the visitor's identity; null when anything about it is wrong. */
export const exchangeCode = async (
  config: GoogleConfig,
  { code, redirectUri, verifier, nonce }: { code: string; redirectUri: string; verifier: string; nonce: string }
): Promise<GoogleIdentity | null> => {
  const response = await fetch(config.tokenEndpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    }),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) return null;
  const body = (await response.json()) as { id_token?: unknown };
  return typeof body.id_token === "string" ? readIdToken(config, body.id_token, nonce) : null;
};
