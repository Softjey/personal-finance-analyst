import { headers } from "next/headers";
import { Connect } from "@/components/mcp/connect";
import { getUserId } from "@/lib/auth";
import { listConnections } from "@/lib/oauth/tokens";
import { baseUrl, resourceUrl } from "@/lib/oauth/urls";

export default async function ConnectPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const url = resourceUrl(baseUrl(await headers()));
  const userId = await getUserId();
  const { error } = await searchParams;
  const { protocol, hostname } = new URL(url);
  return (
    <Connect
      url={url}
      publicUrl={protocol === "https:" && hostname !== "localhost" && hostname !== "127.0.0.1"}
      signedIn={userId !== null}
      connections={userId ? listConnections(userId) : []}
      keyError={error === "key" || error === "limit" ? error : null}
    />
  );
}
