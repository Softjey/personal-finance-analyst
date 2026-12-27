import { requireAccountId } from "@/lib/auth";
import { getDashboard } from "@/lib/dashboard/store";

export async function GET() {
  const userId = await requireAccountId();
  if (userId instanceof Response) return userId;
  return Response.json(getDashboard(userId), { headers: { "cache-control": "no-store" } });
}
