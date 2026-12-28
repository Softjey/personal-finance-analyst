import { headers } from "next/headers";
import { StartImport } from "@/components/start-import/start-import";
import { getUserId } from "@/lib/auth";
import { requireAccountPage } from "@/lib/auth/page";
import { importStatus } from "@/lib/import/status";

export const dynamic = "force-dynamic";

/** "Додати виписку": the files, and then who imports them. */
export default async function Page() {
  await requireAccountPage("/import");
  const userId = (await getUserId())!;
  const request = await headers();
  const languages = (request.get("accept-language") ?? "").split(",").map((tag) => tag.split(";")[0].trim()).filter(Boolean);
  return <StartImport initialStatus={importStatus(userId)} languages={languages} />;
}
