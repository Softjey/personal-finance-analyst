import { NavHeader } from "@/components/shell/nav-header";
import type { GoogleResult } from "@/components/settings/account-card";
import { SettingsView } from "@/components/settings/settings-view";
import { getUserId } from "@/lib/auth";
import { googleConfig } from "@/lib/auth/google";
import { findUser } from "@/lib/auth/users";

const RESULTS: readonly string[] = ["linked", "taken", "password", "limit", "busy"];

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ google?: string }> }) {
  const userId = await getUserId();
  const user = userId ? findUser(userId) : null;
  const { google: result } = await searchParams;
  return (
    <>
      <NavHeader page="settings" />
      <SettingsView
        hasUser={userId !== null}
        account={
          user?.email
            ? { email: user.email, hasPassword: user.passwordHash !== null, googleLinked: user.googleSub !== null }
            : null
        }
        google={googleConfig() !== null}
        googleResult={result && RESULTS.includes(result) ? (result as GoogleResult) : null}
      />
    </>
  );
}
