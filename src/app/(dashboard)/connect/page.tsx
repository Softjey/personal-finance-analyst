import { headers } from "next/headers";
import { Connect } from "@/components/mcp/connect";
import { getUserId } from "@/lib/auth";
import { listConnections } from "@/lib/oauth/tokens";
import { baseUrl, resourceUrl } from "@/lib/oauth/urls";

export default async function ConnectPage() {
  const url = resourceUrl(baseUrl(await headers()));
  const userId = await getUserId();
  const { protocol, hostname } = new URL(url);
  return (
    <Connect
      url={url}
      publicUrl={protocol === "https:" && hostname !== "localhost" && hostname !== "127.0.0.1"}
      // Connecting needs an account: the one place to make this false for guests.
      signedIn={userId !== null}
      connections={userId ? listConnections(userId) : []}
    />
  );
}
