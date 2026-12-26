import { getUserId } from "@/lib/auth";
import { listRules } from "@/lib/personal/store";

export async function GET() {
  const userId = await getUserId();
  return Response.json({ rules: userId ? listRules(userId) : [] });
}
