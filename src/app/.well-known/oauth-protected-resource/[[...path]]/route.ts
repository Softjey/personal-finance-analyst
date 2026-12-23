import { json, preflight } from "@/lib/oauth/http";
import { MCP_PATH, protectedResourceMetadata, requestBaseUrl } from "@/lib/oauth/urls";

export const dynamic = "force-dynamic";
export const OPTIONS = preflight;

/** RFC 9728, at the root and with the MCP path appended. */
export async function GET(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  const suffix = (await params).path?.join("/");
  if (suffix && `/${suffix}` !== MCP_PATH) return json({ error: "not_found" }, 404);
  return json(protectedResourceMetadata(requestBaseUrl(request)));
}
