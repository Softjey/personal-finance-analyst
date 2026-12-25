/** Which assistant a connection came from, so the Connect page can mark its card. */
export type AssistantId = "claude" | "chatgpt" | "claude-code" | "codex" | "cursor" | "vscode";

/**
 * The web assistants are told apart by where they receive their codes, which a stranger cannot take
 * over. Desktop programs all answer on this computer, so for them only the self-chosen name is left:
 * good enough for a label on the user's own page, never for a decision about access.
 */
export const assistantOf = (name: string, redirectUris: readonly string[]): AssistantId | null => {
  const hosts = redirectUris.map((uri) => {
    try {
      const url = new URL(uri);
      return url.protocol === "https:" ? url.host : "";
    } catch {
      return "";
    }
  });
  if (hosts.some((host) => host === "claude.ai" || host === "claude.com")) return "claude";
  if (hosts.some((host) => host === "chatgpt.com" || host === "chat.openai.com")) return "chatgpt";
  if (/^claude[ -]code\b/i.test(name)) return "claude-code";
  if (/^codex\b/i.test(name)) return "codex";
  if (/^cursor\b/i.test(name)) return "cursor";
  if (/^(visual studio code|vs ?code)\b/i.test(name)) return "vscode";
  return null;
};
