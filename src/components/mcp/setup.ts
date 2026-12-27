/**
 * How the Connect dialog offers one assistant: a one-click install or a page to open, a prompt the
 * assistant can carry out itself, and the manual way, always. Sources: docs/ASSISTANTS.md.
 */
import type { AssistantId } from "@/lib/oauth/assistants";
import { assistantInfo, connectAction, SERVER, type ActionContext } from "./catalog";

/**
 * Only programs that run on the person's computer, may run commands or edit their files with
 * approval, and take a server by a documented command or settings file. Chats in a browser cannot.
 */
export const PROMPT_ASSISTANTS = ["claude-code", "codex", "gemini-cli", "devin", "cursor"] as const satisfies readonly AssistantId[];

export interface AssistantSetup {
  /** The "Connect" button: the assistant opens with everything filled in. */
  install: { href: string; newTab: boolean } | null;
  /** No install link: the button copies the address and opens this page. */
  open: { href: string; copy: string } | null;
  /** The "Copy prompt" button, as a dictionary key and its values. */
  prompt: { key: string; params: Record<string, string> } | null;
  /** Numbered manual steps, as dictionary keys. */
  steps: string[];
  /** What the steps paste somewhere. */
  block: { kind: "address" | "command" | "file"; name?: string; text: string };
  /** For a computer without a browser. */
  noBrowser?: string;
}

/** Their `mcp.steps` begin with "Or", as an alternative to the button; here they stand on their own. */
const OWN_STEPS: Partial<Record<AssistantId, number>> = {
  "claude-code": 2,
  codex: 2,
  "gemini-cli": 2,
  devin: 2,
  vscode: 1,
  cursor: 1,
  lmstudio: 1,
  goose: 1,
  kiro: 1,
};

export const assistantSetup = (id: AssistantId, context: ActionContext): AssistantSetup => {
  const action = connectAction(id, context);
  const { url } = context;
  const own = OWN_STEPS[id];
  const count = own ?? assistantInfo(id).steps ?? 0;
  const steps = Array.from({ length: count }, (_, index) => `${own ? "asst.manual" : "mcp.steps"}.${id}.${index + 1}`);
  const config = JSON.stringify({ mcpServers: { [SERVER]: { url } } }, null, 2);

  let block: AssistantSetup["block"] = { kind: "address", text: url };
  if (action.kind === "command") block = { kind: "command", text: action.command };
  else if (id === "cursor") block = { kind: "file", name: "mcp.json", text: config };
  else if (action.kind === "copy" && action.text !== url) block = { kind: "file", text: action.text };

  let prompt: AssistantSetup["prompt"] = null;
  if ((PROMPT_ASSISTANTS as readonly AssistantId[]).includes(id)) {
    if (id === "cursor") prompt = { key: "asst.prompt.file", params: { file: "~/.cursor/mcp.json", text: config } };
    else if (action.kind === "command") {
      prompt = { key: id === "gemini-cli" ? "asst.prompt.gemini" : "asst.prompt.command", params: { command: action.command } };
    }
  }

  return {
    install: action.kind === "link" ? { href: action.href, newTab: action.newTab } : null,
    open: action.kind === "open" ? { href: action.href, copy: action.copy } : null,
    prompt,
    steps,
    block,
    ...(action.kind === "command" && action.noBrowser ? { noBrowser: action.noBrowser } : {}),
  };
};
