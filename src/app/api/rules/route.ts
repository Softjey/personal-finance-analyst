import { getUserId } from "@/lib/auth";
import { listCategoryRules } from "@/lib/dataset/store";

export async function GET() {
  const userId = await getUserId();
  return Response.json({ rules: userId ? listCategoryRules(userId) : [] });
}
