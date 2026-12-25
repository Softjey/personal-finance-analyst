import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect as goTo } from "next/navigation";
import { Consent, type ConsentProps } from "@/components/mcp/consent";
import { accountOf, getUserId } from "@/lib/auth";
import { getDataset } from "@/lib/dataset";
import { LanguageProvider } from "@/lib/i18n-context";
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
  // Only an account can approve. The whole request goes along, so signing in comes back to it.
  if (!userId || !accountOf(userId).signedIn) {
    goTo(`/sign-in?${new URLSearchParams({ next: `/oauth/authorize?${params}` })}`);
  }
  const dataset = await getDataset(userId);
  return {
    clientName: request.client.name,
    redirectHost: redirect.host,
    loopback: isLoopback(redirect),
    unknownSite: !isLoopback(redirect) && !isKnownAssistant(redirect),
    scopes: request.scopes,
    params: request.params,
    data: !dataset.accounts.length ? "empty" : dataset.isDemo ? "demo" : "ready",
  };
};

export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Query> }) {
  const props = await consentProps(await searchParams);
  return (
    <LanguageProvider>
      <Consent {...props} />
    </LanguageProvider>
  );
}
