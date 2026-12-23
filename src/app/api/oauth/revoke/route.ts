import { json, limited, oauthErrorResponse, preflight, readForm } from "@/lib/oauth/http";
import { revokeToken } from "@/lib/oauth/tokens";

export const OPTIONS = preflight;

export async function POST(request: Request) {
  try {
    const blocked = limited(request, "oauth-revoke", 600, 60 * 1000);
    if (blocked) return blocked;
    const form = await readForm(request);
    revokeToken(form.get("token") ?? "", form.get("client_id") ?? "");
    return json({});
  } catch (error) {
    return oauthErrorResponse(error);
  }
}
