import type { ImportStatus } from "@/components/start-import/logic";
import type { AssistantId } from "@/lib/oauth/assistants";

export interface OnboardingStatus {
  /** One entry per grant; null for an assistant we do not recognise. */
  connections: (AssistantId | null)[];
  uploads: ImportStatus["uploads"];
  hasData: boolean;
}
