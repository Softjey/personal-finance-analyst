import { rateLimit } from "@/lib/ai";
import { registerClient } from "@/lib/oauth/clients";
import { json, limited, oauthErrorResponse, preflight, readBody } from "@/lib/oauth/http";

export const OPTIONS = preflight;

export async function POST(request: Request) {
  try {
    const blocked = limited(request, "oauth-register", 300, 60 * 60 * 1000);
    if (blocked) return blocked;
    // A ceiling across all addresses keeps app.db from being filled with registrations.
    if (!rateLimit("oauth-register:total", 2000, 60 * 60 * 1000).ok) return json({ error: "rate_limited" }, 429);
    const text = await readBody(request, 16 * 1024);
    let body: unknown = null;
    try {
      body = JSON.parse(text ?? "");
    } catch {
      // Rejected by the validation below.
    }
    return json(registerClient(body), 201);
  } catch (error) {
    return oauthErrorResponse(error);
  }
}
