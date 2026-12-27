import { NavHeader } from "@/components/shell/nav-header";
import { headers } from "next/headers";
import { Connect } from "@/components/mcp/connect";
import { accountOf, getUserId } from "@/lib/auth";
import { listConnections } from "@/lib/oauth/tokens";
import { baseUrl, chatgptPluginUrl, isPublicUrl, resourceUrl } from "@/lib/oauth/urls";

export default async function ConnectPage() {
  const url = resourceUrl(baseUrl(await headers()));
  const userId = await getUserId();
  return (
    <>
      <NavHeader page="connect" />
      <Connect
        url={url}
        publicUrl={isPublicUrl(url)}
        signedIn={accountOf(userId).signedIn}
        chatgptPlugin={chatgptPluginUrl()}
        connections={userId ? listConnections(userId) : []}
      />
    </>
  );
}
