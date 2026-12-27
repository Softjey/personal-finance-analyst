/** The assistants the person has connected, one entry each, from the list of grants. */
import { ASSISTANTS } from "@/components/mcp/catalog";
import type { AssistantId } from "@/lib/oauth/assistants";
import type { Connection } from "@/lib/oauth/tokens";

export interface ConnectedAssistant {
  id: AssistantId;
  name: string;
  /** Every grant it holds: disconnecting ends all of them. */
  grants: string[];
}

export const connectedAssistants = (connections: readonly Connection[]): ConnectedAssistant[] =>
  ASSISTANTS.flatMap(({ id, name }) => {
    const grants = connections.filter((item) => item.assistant === id).map((item) => item.id);
    return grants.length ? [{ id, name, grants }] : [];
  });

/** Where a new chat of each assistant starts; those without such an address have no button. */
const HOMES: Partial<Record<AssistantId, string>> = {
  chatgpt: "https://chatgpt.com/",
  claude: "https://claude.ai/new",
  gemini: "https://gemini.google.com/app",
  grok: "https://grok.com/",
  perplexity: "https://www.perplexity.ai/",
  mistral: "https://chat.mistral.ai/",
  "claude-code": "claude-cli://open",
  codex: "codex://new",
};

export const chatHome = (id: AssistantId): string | null => HOMES[id] ?? null;
