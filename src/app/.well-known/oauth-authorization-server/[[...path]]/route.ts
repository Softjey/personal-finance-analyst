import { json, preflight } from "@/lib/oauth/http";
import { authorizationServerMetadata, MCP_PATH, requestBaseUrl } from "@/lib/oauth/urls";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** RFC 8414, at the root and with the MCP path appended, which some clients try. */
export async function GET(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  const suffix = (await params).path?.join("/");
  if (suffix && `/${suffix}` !== MCP_PATH) return json({ error: "not_found" }, 404);
  return json(authorizationServerMetadata(requestBaseUrl(request)));
}
