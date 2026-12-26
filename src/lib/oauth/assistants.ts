/** Which assistant a connection came from, so the Connect page can mark its card. */
export type AssistantId =
  | "chatgpt"
  | "claude"
  | "gemini"
  | "grok"
  | "perplexity"
  | "mistral"
  | "claude-code"
  | "codex"
  | "cursor"
  | "vscode"
  | "gemini-cli"
  | "antigravity"
  | "kiro"
  | "lmstudio"
  | "goose"
  | "raycast"
  | "zed"
  | "jetbrains"
  | "devin";

/** Google's account-linking relay, which any Google project can use; only Gemini's own ids have an underscore. */
const GEMINI_RELAY = ["oauth-redirect", "oauth-redirect-sandbox", "oauth-redirect-test"].map(
  (host) => `${host}.googleusercontent.com`
);

/**
 * The addresses each company's assistant receives codes at (sources in docs/ASSISTANTS.md). Matched
 * by exact host and path, because other pages on these hosts can hand a code to third parties (a
 * custom GPT's callback on chatgpt.com, say).
 */
const CALLBACKS: readonly [AssistantId, readonly string[], RegExp][] = [
  ["claude", ["claude.ai", "claude.com"], /^\/api\/mcp\/auth_callback$/],
  ["chatgpt", ["chatgpt.com", "chat.openai.com"], /^\/(connector_platform_oauth_redirect|connector\/oauth\/[\w-]+)$/],
  ["gemini", GEMINI_RELAY, /^\/[ra]\/user_bound_custom-mcp-[\w-]+$/],
  ["grok", ["grok.com"], /^\/connectors-oauth-exchange-code\/$/],
  ["perplexity", ["www.perplexity.ai", "enterprise.perplexity.ai"], /^\/rest\/connections\/oauth_callback$/],
  ["mistral", ["callback.mistral.ai"], /^\/v1\/integrations_auth\/oauth2_callback$/],
  ["antigravity", ["antigravity.google"], /^\/oauth-callback$/],
  ["cursor", ["www.cursor.com"], /^\/agents\/mcp\/oauth\/callback$/],
  ["vscode", ["vscode.dev", "insiders.vscode.dev"], /^\/redirect$/],
];

/** Assistants that run in their company's cloud: recognised by where the code goes, never by name. */
const WEB: readonly AssistantId[] = ["claude", "chatgpt", "gemini", "grok", "perplexity", "mistral"];

export const callbackOf = (uri: URL): AssistantId | null => {
  // A query could tell the page where to send the code next.
  if (uri.protocol !== "https:" || uri.search) return null;
  return CALLBACKS.find(([, hosts, path]) => hosts.includes(uri.host) && path.test(uri.pathname))?.[0] ?? null;
};

/**
 * vscode.dev/redirect forwards the code to the address in `state`: back into the app on the user's
 * computer (or vscode.dev itself) is fine, any other website is not.
 */
export const relaysHome = (uri: URL, state: string | null): boolean => {
  if (callbackOf(uri) !== "vscode") return true;
  try {
    const target = new URL(state ?? "");
    if (target.protocol === "vscode:" || target.protocol === "vscode-insiders:") return true;
    return target.protocol === "https:" && (target.host === "vscode.dev" || target.host === "insiders.vscode.dev");
  } catch {
    return false;
  }
};

const NAMES: readonly [AssistantId, RegExp][] = [
  ["claude-code", /^claude[ -]code\b/i],
  ["codex", /^codex\b/i],
  // Cursor was renamed to Grok Build in November 2026.
  ["cursor", /^(cursor|grok build)\b/i],
  ["vscode", /^(visual studio code|vs ?code)\b/i],
  ["gemini-cli", /^gemini[ -]cli\b/i],
  ["antigravity", /^antigravity\b/i],
  ["kiro", /^kiro\b/i],
  ["lmstudio", /^lm ?studio\b/i],
  ["goose", /^goose\b/i],
  ["raycast", /^raycast\b/i],
  ["zed", /^zed\b/i],
  ["jetbrains", /^(jetbrains|intellij)\b/i],
  ["devin", /^(devin|windsurf)\b/i],
];

/**
 * Web assistants are told apart by where they receive their codes. Programs answer on this
 * computer, so for them only the self-chosen name is left: good enough for a label on the user's own
 * page, never for a decision about access. A registration with any other address gets no label.
 */
export const assistantOf = (name: string, redirectUris: readonly string[]): AssistantId | null => {
  const targets = redirectUris.map((uri) => {
    try {
      const url = new URL(uri);
      const local = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
      return local ? "local" : callbackOf(url);
    } catch {
      return null;
    }
  });
  for (const web of WEB) {
    if (targets.length && targets.every((target) => target === web)) return web;
  }
  const named = NAMES.find(([, pattern]) => pattern.test(name))?.[0];
  return named && targets.every((target) => target === "local" || target === named) ? named : null;
};
