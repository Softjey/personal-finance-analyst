import type { GoogleResult } from "@/components/settings/account-group";
import { SettingsView } from "@/components/settings/settings-view";
import { getUserId } from "@/lib/auth";
import { googleConfig } from "@/lib/auth/google";
import { requireAccountPage } from "@/lib/auth/page";
import { findUser } from "@/lib/auth/users";

const RESULTS: readonly string[] = ["linked", "taken", "password", "limit", "busy"];

/** Only for accounts: without one there is only demo data, and nothing to set. */
export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ google?: string }> }) {
  await requireAccountPage("/settings");
  const user = findUser((await getUserId())!)!;
  const { google: result } = await searchParams;
  return (
    <SettingsView
      account={{ email: user.email!, hasPassword: user.passwordHash !== null, googleLinked: user.googleSub !== null }}
      google={googleConfig() !== null}
      googleResult={result && RESULTS.includes(result) ? (result as GoogleResult) : null}
    />
  );
}
