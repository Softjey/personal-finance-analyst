import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Onboarding } from "@/components/onboarding/onboarding";
import { accountOf, getUserId } from "@/lib/auth";
import { DISPLAY_CURRENCY_SETTING, getDataset } from "@/lib/dataset";
import { getSetting } from "@/lib/dataset/store";
import { baseUrl, chatgptPluginUrl, isPublicUrl, resourceUrl } from "@/lib/oauth/urls";
import { pendingOnboarding } from "@/lib/onboarding/state";
import { onboardingStatus } from "@/lib/onboarding/status";
import { HAS_BUSINESS_SETTING } from "@/lib/settings/business";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "My Finance", robots: { index: false } };

/** The first sign-in of a new account, resumed at the step it was left on. */
export default async function WelcomePage() {
  const userId = await getUserId();
  if (!userId || !accountOf(userId).signedIn) redirect(`/sign-in?${new URLSearchParams({ next: "/welcome" })}`);
  const saved = pendingOnboarding(userId);
  if (!saved) redirect("/");
  const request = await headers();
  const url = resourceUrl(baseUrl(request));
  const languages = (request.get("accept-language") ?? "").split(",").map((tag) => tag.split(";")[0].trim()).filter(Boolean);
  return (
    <Onboarding
      saved={saved}
      // Null until chosen: the screen then suggests one from the language.
      currency={getSetting<string>(userId, DISPLAY_CURRENCY_SETTING) ?? null}
      fallbackCurrency={(await getDataset(userId)).displayCurrency}
      business={getSetting<boolean>(userId, HAS_BUSINESS_SETTING) ?? false}
      initialStatus={onboardingStatus(userId)}
      languages={languages}
      server={{ url, publicUrl: isPublicUrl(url), chatgptPlugin: chatgptPluginUrl() }}
    />
  );
}
