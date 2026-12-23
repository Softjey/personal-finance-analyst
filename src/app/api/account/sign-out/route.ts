import { endSession, requireSameOrigin } from "@/lib/auth";

export async function POST(request: Request) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  await endSession();
  return Response.json({ ok: true });
}
