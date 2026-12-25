import type { Metadata } from "next";
import { SignIn } from "@/components/auth/sign-in";
import { accountOf, getUserId } from "@/lib/auth";
import { googleConfig } from "@/lib/auth/google";
import { safeNext } from "@/lib/auth/next";
import { resetAvailable } from "@/lib/auth/reset-email";
import { LanguageProvider } from "@/lib/i18n-context";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Personal Finance Analyst", robots: { index: false } };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string; mode?: string }> }) {
  const query = await searchParams;
  const account = accountOf(await getUserId());
  return (
    <LanguageProvider>
      <SignIn
        next={safeNext(typeof query.next === "string" ? query.next : null)}
        google={googleConfig() !== null}
        reset={resetAvailable()}
        error={typeof query.error === "string" ? query.error : null}
        signedIn={account.signedIn}
        isGuest={account.isGuest}
        mode={query.mode === "signin" || query.mode === "signup" ? query.mode : null}
      />
    </LanguageProvider>
  );
}
