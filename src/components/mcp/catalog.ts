/** Every assistant on the Connect page and the one thing to do for each. Sources: docs/ASSISTANTS.md. */
import type { AssistantId } from "@/lib/oauth/assistants";

/** The name the server has in assistants' settings and commands. */
export const SERVER = "personal-finance-analyst";
export const TITLE = "Personal Finance Analyst";

export interface AssistantInfo {
  id: AssistantId;
  name: string;
  /** Shown first; the rest sit behind "More assistants". */
  main?: boolean;
  /** Runs in its company's cloud, so it cannot reach a local address. */
  cloud?: boolean;
  /** Numbered `mcp.steps.<id>.<n>` strings shown under the button, or under the fallback for links. */
  steps?: number;
}

/** In the order of how many ordinary people are likely to use each one, the most useful first. */
export const ASSISTANTS: readonly AssistantInfo[] = [
  { id: "chatgpt", name: "ChatGPT", main: true, cloud: true, steps: 3 },
  { id: "claude", name: "Claude", main: true, cloud: true, steps: 3 },
  { id: "gemini", name: "Gemini", main: true, cloud: true, steps: 2 },
  { id: "grok", name: "Grok", main: true, cloud: true, steps: 2 },
  { id: "perplexity", name: "Perplexity", main: true, cloud: true, steps: 3 },
  { id: "mistral", name: "Le Chat (Vibe)", cloud: true, steps: 2 },
  { id: "vscode", name: "VS Code", steps: 1 },
  { id: "cursor", name: "Cursor", steps: 1 },
  { id: "claude-code", name: "Claude Code" },
  { id: "codex", name: "Codex" },
  { id: "gemini-cli", name: "Gemini CLI" },
  { id: "antigravity", name: "Antigravity", steps: 2 },
  { id: "lmstudio", name: "LM Studio", steps: 1 },
  { id: "goose", name: "Goose", steps: 1 },
  { id: "kiro", name: "Kiro", steps: 1 },
  { id: "raycast", name: "Raycast", steps: 2 },
  { id: "zed", name: "Zed", steps: 1 },
  { id: "jetbrains", name: "JetBrains", steps: 1 },
  { id: "devin", name: "Devin (Windsurf)" },
];

export const assistantInfo = (id: AssistantId): AssistantInfo => ASSISTANTS.find((item) => item.id === id)!;

export type ConnectAction =
  /** One click: the assistant opens with everything filled in. */
  | { kind: "link"; href: string; newTab: boolean }
  /** No install link exists: copy the address and open the exact page. */
  | { kind: "open"; href: string; copy: string }
  | { kind: "command"; command: string; noBrowser?: string }
  /** No link and no page: copy the address or a settings file. */
  | { kind: "copy"; text: string };

export interface ActionContext {
  /** The MCP address. */
  url: string;
  /** Set once OpenAI lists the plugin in its directory: then ChatGPT is one click too. */
  chatgptPlugin?: string | null;
}

const json = (value: unknown): string => JSON.stringify(value, null, 2);
/** Base64 of JSON, as Cursor and LM Studio read it. The address is ASCII. */
const base64 = (value: unknown): string => encodeURIComponent(btoa(JSON.stringify(value)));
const link = (href: string, newTab = false): ConnectAction => ({ kind: "link", href, newTab });

export const connectAction = (id: AssistantId, { url, chatgptPlugin }: ActionContext): ConnectAction => {
  const open = (href: string): ConnectAction => ({ kind: "open", href, copy: url });
  const servers = { [SERVER]: { url } };
  switch (id) {
    case "chatgpt":
      return chatgptPlugin ? link(chatgptPlugin, true) : open("https://chatgpt.com/plugins");
    case "claude":
      return link(
        `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent(TITLE)}&connectorUrl=${encodeURIComponent(url)}`,
        true
      );
    case "gemini":
      return open("https://gemini.google.com/apps");
    case "grok":
      return open("https://grok.com/connectors");
    case "perplexity":
      return open("https://www.perplexity.ai/computer/plugins");
    case "mistral":
      return open("https://chat.mistral.ai/");
    case "vscode":
      return link(`vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: SERVER, type: "http", url }))}`);
    case "cursor":
      return link(`cursor://anysphere.cursor-deeplink/mcp/install?name=${SERVER}&config=${base64({ url })}`);
    case "lmstudio":
      return link(`lmstudio://add_mcp?name=${SERVER}&config=${base64({ url })}`);
    case "goose":
      return link(
        `goose://extension?url=${encodeURIComponent(url)}&type=streamable_http&id=${SERVER}&name=${encodeURIComponent(TITLE)}&description=${encodeURIComponent("Questions about your own bank statements")}`
      );
    case "kiro":
      return link(`https://kiro.dev/launch/mcp/add?name=${SERVER}&config=${encodeURIComponent(JSON.stringify({ url }))}`, true);
    case "claude-code":
      // `claude mcp add` does not start the sign-in; `codex mcp add` does.
      return {
        kind: "command",
        command: `claude mcp add --scope user --transport http ${SERVER} ${url}\nclaude mcp login ${SERVER}`,
        noBrowser: `claude mcp login ${SERVER} --no-browser`,
      };
    case "codex":
      return { kind: "command", command: `codex mcp add ${SERVER} --url ${url}`, noBrowser: `codex mcp login ${SERVER} --no-browser` };
    case "gemini-cli":
      return { kind: "command", command: `gemini mcp add --scope user --transport http ${SERVER} ${url}` };
    case "devin":
      return { kind: "command", command: `devin mcp add -s user ${SERVER} ${url}\ndevin mcp login ${SERVER}` };
    case "antigravity":
      return { kind: "copy", text: url };
    case "zed":
      return { kind: "copy", text: json({ context_servers: servers }) };
    case "raycast":
    case "jetbrains":
      return { kind: "copy", text: json({ mcpServers: servers }) };
  }
};
