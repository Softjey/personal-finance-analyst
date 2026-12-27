import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect as goTo } from "next/navigation";
import { Consent, type ConsentProps } from "@/components/mcp/consent";
import { accountOf, getUserId } from "@/lib/auth";
import { getDataset } from "@/lib/dataset";
import { assistantOf, callbackOf } from "@/lib/oauth/assistants";
import { parseAuthorization } from "@/lib/oauth/authorize";
import { isKnownAssistant, isLoopback } from "@/lib/oauth/clients";
import { baseUrl } from "@/lib/oauth/urls";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false } };

type Query = Record<string, string | string[] | undefined>;

const consentProps = async (query: Query): Promise<ConsentProps> => {
  const params = new URLSearchParams(
    Object.entries(query).flatMap(([name, value]) => (value === undefined ? [] : [value].flat().map((v) => [name, v])))
  );
  const parsed = parseAuthorization(params, baseUrl(await headers()));
  if (!("request" in parsed)) return { problem: parsed.problem };
  const { request } = parsed;
  const redirect = new URL(request.redirectUri);
  const userId = await getUserId();
  const known = isKnownAssistant(redirect, request.state);
  // Desktop VS Code gets its code through vscode.dev, which hands it back to the app.
  const local = isLoopback(redirect) || (known && callbackOf(redirect) === "vscode");
  // Only an account can approve. The whole request goes along, so signing in comes back to it.
  if (!userId || !accountOf(userId).signedIn) {
    goTo(`/sign-in?${new URLSearchParams({ next: `/oauth/authorize?${params}` })}`);
  }
  const dataset = await getDataset(userId);
  return {
    clientName: request.client.name,
    // For the name and drawing on the page only. A web assistant is told by where access goes, a
    // program on this computer by the name it chose; an unknown website never gets a label.
    assistant: known ? callbackOf(redirect) : local ? assistantOf(request.client.name, [request.redirectUri]) : null,
    loopback: local,
    unknownSite: !local && !known ? redirect.host : null,
    known,
    scopes: request.scopes,
    params: request.params,
    data: !dataset.accounts.length ? "empty" : dataset.isDemo ? "demo" : "ready",
  };
};

export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Query> }) {
  const props = await consentProps(await searchParams);
  return (
    <Consent {...props} />
  );
}
