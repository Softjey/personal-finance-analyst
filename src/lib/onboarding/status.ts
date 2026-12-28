/** What can change behind the first sign-in screens: an assistant connects, files wait, data arrives. */
import { importStatus } from "@/lib/import/status";
import { listConnections } from "@/lib/oauth/tokens";
import { waitingFiles } from "@/components/start-import/logic";
import { hasRealAccounts } from "@/lib/settings/account";
import type { OnboardingStatus } from "./types";

export const onboardingStatus = (userId: string): OnboardingStatus => ({
  connections: listConnections(userId).map(({ assistant }) => assistant),
  uploads: waitingFiles(importStatus(userId)),
  hasData: hasRealAccounts(userId),
});
