import { SettingsView } from "@/components/settings/settings-view";
import { getUserId } from "@/lib/auth";
import { hasAccessKey } from "@/lib/settings/account";

export default async function SettingsPage() {
  const userId = await getUserId();
  return <SettingsView hasAccount={userId !== null} hasKey={userId !== null && hasAccessKey(userId)} />;
}
