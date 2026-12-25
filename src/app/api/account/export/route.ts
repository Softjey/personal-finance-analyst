import { toLang } from "@/lib/i18n/detect";
import { getUserId } from "@/lib/auth";
import { download, exportCsv, exportJson } from "@/lib/settings/export";

export async function GET(request: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "not_found" }, { status: 404 });
  const query = new URL(request.url).searchParams;
  const day = new Date().toISOString().slice(0, 10);
  if (query.get("format") === "csv") {
    const lang = toLang(query.get("lang"));
    return download(exportCsv(userId, lang), `personal-finance-analyst-transactions-${day}.csv`, "text/csv");
  }
  return download(exportJson(userId), `personal-finance-analyst-export-${day}.json`, "application/json");
}
