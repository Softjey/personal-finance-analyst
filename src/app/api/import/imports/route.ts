import { getUserId } from "@/lib/auth";
import { listImports } from "@/lib/import/service";
import { respond } from "../http";

export async function GET() {
  const userId = await getUserId();
  return respond(async () => ({ imports: userId ? listImports(userId) : [] }));
}
