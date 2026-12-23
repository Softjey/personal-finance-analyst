import { clientIp, getAllowance } from "@/lib/ai";
import { getUserId } from "@/lib/auth";

export async function GET(request: Request) {
  const allowance = getAllowance(await getUserId(), { ip: clientIp(request) });
  return Response.json(
    { ...allowance, resetsAt: allowance.resetsAt === null ? null : new Date(allowance.resetsAt).toISOString() },
    { headers: { "cache-control": "no-store" } }
  );
}
