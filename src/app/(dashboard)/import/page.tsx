import { NavHeader } from "@/components/shell/nav-header";
import { cookies, headers } from "next/headers";
import { StartImport } from "@/components/start-import/start-import";
import { ASSISTANT_COOKIE, toAssistant, toWay, WAY_COOKIE } from "@/components/start-import/logic";
import { getUserId } from "@/lib/auth";
import { requireAccountPage } from "@/lib/auth/page";
import { listDrafts, listUploads } from "@/lib/import/service";
import { listConnections } from "@/lib/oauth/tokens";
import { baseUrl, chatgptPluginUrl, isPublicUrl, resourceUrl } from "@/lib/oauth/urls";

export const dynamic = "force-dynamic";

/** The start of an import: with the person's own assistant, or with ours. */
export default async function Page() {
  await requireAccountPage("/import");
  const userId = (await getUserId())!;
  const request = await headers();
  const jar = await cookies();
  const url = resourceUrl(baseUrl(request));
  const connections = listConnections(userId);
  return (
    <>
      <NavHeader page="import" />
      <StartImport
        initialWay={toWay(jar.get(WAY_COOKIE)?.value)}
        languages={(request.get("accept-language") ?? "").split(",").map((tag) => tag.split(";")[0].trim()).filter(Boolean)}
        own={{
          url,
          publicUrl: isPublicUrl(url),
          chatgptPlugin: chatgptPluginUrl(),
          connected: connections.map((item) => item.assistant),
          initialAssistant: toAssistant(jar.get(ASSISTANT_COOKIE)?.value ?? connections.find((item) => item.assistant)?.assistant),
          initialStatus: {
            uploads: listUploads(userId).map(({ id, name, rowCount }) => ({ id, name, rowCount })),
            drafts: listDrafts(userId).map(({ id, files }) => ({ id, files })),
            questions: 0,
            connections: connections.map(({ assistant, lastUsedAt }) => ({ assistant, lastUsedAt })),
          },
        }}
      />
    </>
  );
}
