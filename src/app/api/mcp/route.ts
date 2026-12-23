import { handleMcp } from "@/lib/mcp/handler";
import { preflight } from "@/lib/oauth/http";

export const GET = handleMcp;
export const POST = handleMcp;
export const DELETE = handleMcp;
export const OPTIONS = preflight;
