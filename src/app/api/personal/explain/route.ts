import { getUserId } from "@/lib/auth";
import { explainRow } from "@/lib/personal/preview";
import { PersonalError } from "@/lib/personal/store";

/** Why a transaction has its category. */
export async function GET(request: Request) {
  const userId = await getUserId();
  const id = new URL(request.url).searchParams.get("id");
  if (!userId || !id) return Response.json({ error: "not_found" }, { status: 404 });
  try {
    return Response.json({ explanation: explainRow(userId, id) });
  } catch (error) {
    if (error instanceof PersonalError) return Response.json({ error: "not_found" }, { status: 404 });
    return Response.json({ error: "failed" }, { status: 500 });
  }
}
