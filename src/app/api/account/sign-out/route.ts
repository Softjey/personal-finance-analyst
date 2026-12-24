import { endSession, requireSameOrigin } from "@/lib/auth";
import { limitWrites } from "@/lib/http/guard";

export async function POST(request: Request) {
  const refused = requireSameOrigin(request) ?? limitWrites(request);
  if (refused) return refused;
  await endSession();
  return Response.json({ ok: true });
}
