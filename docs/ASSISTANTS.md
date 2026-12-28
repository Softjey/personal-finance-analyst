# Connecting assistants

How each assistant connects to our remote MCP server (`/api/mcp`, Streamable HTTP, OAuth 2.1 with PKCE and dynamic client registration). Checked **2026-12-28** against the pages linked below. "Official" means the maker's own documentation; "reports" means third-party guides or bug reports, to be confirmed with a real sign-in. **No connection was completed with a real account.** Gemini's add dialog was opened on a signed-in personal account (nothing added); the other web pages were opened signed out and showed a public page or a sign-in. The one end-to-end check with a real program: the Codex CLI signed in against a local copy of this server (OAuth, loopback callback) on the same date.

## Summary

| Assistant | What the Connect page does | Source | Plans and limits | Sign-in returns to | Missing on our side |
| - | - | - | - | - | - |
| ChatGPT | Copy address, open `chatgpt.com/plugins`, three steps. One click only once [listed](listing/chatgpt/README.md) | [official](https://developers.openai.com/plugins/deploy/connect-chatgpt), [plans](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) | Web only. Plans named: Business, Enterprise, Edu; the page does not say what Plus or Pro get | `chatgpt.com/connector_platform_oauth_redirect` (we send `iss`) or `/connector/oauth/{id}` | Nothing |
| Claude (web, desktop, mobile) | One click: add-connector dialog filled in | [install link](https://claude.com/docs/connectors/building/directory-vs-custom), [adding](https://claude.com/docs/connectors/custom/add-unlisted), [auth](https://claude.com/docs/connectors/building/authentication) | Free plan: one custom connector. Team and Enterprise: an owner adds it | `claude.ai/api/mcp/auth_callback` | Nothing |
| Gemini app | One click: `gemini.google.com/customize/connectors?mcp_url=` opens the add dialog filled in. **The parameter is not documented**: seen in the app | [official help](https://support.google.com/gemini/answer/17209137), [redirects](https://developers.google.com/connected-apps/mcp/oauth) | Personal account, history on, added on the web. The help page still says US, 18+, English; on 2026-12-28 the dialog opened on a Plus account located in Poland | `oauth-redirect[-sandbox\|-test].googleusercontent.com/{r,a}/user_bound_custom-mcp-…` (hosts official, id shape from reports) | Nothing |
| Grok | Copy, open `grok.com/connectors` | [official](https://docs.x.ai/grok/connectors) | All users; Business needs an admin first | `grok.com/connectors-oauth-exchange-code/` (reports) | Nothing |
| Perplexity | Copy, open `perplexity.ai/computer/plugins` | [official](https://www.perplexity.ai/help-center/en/articles/13915507-adding-custom-remote-connectors) | Availability depends on plan and admin settings | `www.perplexity.ai/rest/connections/oauth_callback` (official); `enterprise.perplexity.ai` (reports) | Nothing |
| Le Chat, now Vibe | Copy, open `chat.mistral.ai/connections` (address from [a third-party guide](https://docs.zapier.com/mcp/get-started/connect/mistral); Mistral documents none) | [official](https://docs.mistral.ai/vibe/work/web/connectors/mcp-connectors) | Administrators only; on Free, Pro and Max the account owner is one | `callback.mistral.ai/v1/integrations_auth/oauth2_callback` (reports) | Nothing |
| VS Code | One click: `vscode:mcp/install?{json}` | [official](https://code.visualstudio.com/api/extension-guides/ai/mcp) | Copilot's own limits | Loopback or `vscode.dev/redirect` | Nothing |
| Cursor (now Grok Build) | One click: `cursor://anysphere.cursor-deeplink/mcp/install` | [official](https://docs.grok.com/build/agents-window/mcp/install-links) | | `localhost:8787/callback`, `www.cursor.com/agents/mcp/oauth/callback` | Nothing |
| LM Studio | One click: `lmstudio://add_mcp`; by hand `mcp.json` | [link](https://lmstudio.ai/docs/app/mcp/deeplink), [OAuth](https://lmstudio.ai/docs/integrations/mcp-remote) | 0.3.17 or later; OAuth needs a current version | `127.0.0.1` loopback | Nothing known |
| Goose | One click: `goose://extension?url=…&type=streamable_http` | [official](https://goose-docs.ai/docs/getting-started/using-extensions) | | Loopback (assumed) | Nothing known |
| Kiro | One click: `kiro.dev/launch/mcp/add` | [official](https://kiro.dev/docs/mcp/share/) | | Not documented | Nothing known |
| Claude Code | Command: `claude mcp add` + `claude mcp login` | [official](https://code.claude.com/docs/en/mcp) | | Loopback, any port | Nothing |
| Codex | Command: `codex mcp add --url` (starts sign-in) | [official](https://developers.openai.com/codex/mcp) | | Loopback | Nothing |
| Gemini CLI | Command: `gemini mcp add --scope user --transport http`, then `/mcp auth` | [official](https://geminicli.com/docs/tools/mcp-server/) | Free tier and Google One: replaced by Antigravity CLI on 2026-06-18 | `localhost:{port}/oauth/callback` | Nothing |
| Antigravity | Copy the address; three steps inside the app | [official](https://antigravity.google/docs/mcp/) | | `antigravity.google/oauth-callback` | Nothing |
| Devin Desktop and CLI (Windsurf) | Command: `devin mcp add` + `devin mcp login` | [official](https://docs.devin.ai/cli/extensibility/mcp/configuration) | | Loopback (assumed) | Nothing known |
| Raycast | Copy settings (`mcpServers`), import. A `raycast://mcp/install` link appears in third-party posts only, so it is not used | [official](https://manual.raycast.com/ai/model-context-protocol) | Raycast Pro | Not documented | Unknown |
| Zed | Copy settings (`context_servers`), add as a remote server | [official](https://zed.dev/docs/ai/mcp) | | Loopback (assumed) | Nothing known |

"Unknown" or undocumented callbacks still work if they are `https` or loopback: the consent page then warns that it does not know the address. A custom scheme (`app://…`) would be refused.

## Not on the page

- **Microsoft Copilot, consumer app:** no way for a person to add a server (reports). **Microsoft 365 Copilot and Copilot Studio** take one from an administrator or agent maker, in [Copilot Studio](https://learn.microsoft.com/en-us/microsoft-copilot-studio/mcp-add-existing-server-to-agent) with "dynamic discovery" (DCR). Its callback is per environment, so consent would warn.
- **DeepSeek:** no MCP support found in the consumer app.
- **JetBrains AI Assistant:** takes a remote server address but cannot do the OAuth sign-in ([LLM-25012](https://youtrack.jetbrains.com/issue/LLM-25012), open). The workaround is a third-party bridge, so it was removed on 2026-12-28.
- **Notion:** MCP connections for custom agents, [Business and Enterprise only](https://www.notion.com/help/mcp-connections-for-custom-agents).
- **Gemini Code Assist:** configured by editing its settings file ([official](https://developers.google.com/gemini-code-assist/docs/use-agentic-chat-pair-programmer)); the address is under "For developers".
- **Manus and others:** no official add-by-URL flow verified.

## Links that open an assistant with a question

`askLink(assistant, text)` in `src/components/mcp/ask-link.ts`. All fill the message box; the person sends.

| Assistant | Link | Source |
| - | - | - |
| Claude (needs the desktop app) | `claude://claude.ai/new?q=` | [official](https://claude.com/docs/desktop/deep-links) |
| Claude Code | `claude-cli://open?q=` | [official](https://code.claude.com/docs/en/deep-links) |
| Codex app | `codex://new?prompt=` | [official](https://developers.openai.com/codex/app/commands) |
| Cursor | `https://cursor.com/link/prompt?text=` | [official](https://docs.grok.com/build/agents-window/reference/deeplinks) |

`chatgpt.com/?q=`, `claude.ai/new?q=` and similar web addresses work today according to third-party posts, but no official page promises them, so they are not used. Gemini has none.

## Protocol decisions

- **Client ID metadata documents (CIMD): not added.** The [current spec](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) prefers them and calls dynamic registration deprecated; ChatGPT and Claude prefer them too. But every client above still falls back to dynamic registration, so adding them would only make the server fetch addresses that strangers name. Revisit when a client that matters drops dynamic registration.
- **MCP 2026-07-28: not added.** Newer clients are [required to handle older servers](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning): our `400` is not one of the new error codes, so they fall back to `initialize` (a test checks this). The SDK in use speaks up to 2025-11-25; the new version needs the separate version 2 SDK.

## Adding one later

1. A row in `src/components/mcp/catalog.ts` with its action, and texts in three languages.
2. If it signs in through a website, its exact callback host and path in `src/lib/oauth/assistants.ts`, with a test.
3. A row here, with the source and date.

## Prompt that connects (the signed-in Connect dialog)

"Copy prompt" is offered to Claude Code, Codex, Gemini CLI, Devin and Cursor only (`src/components/mcp/setup.ts`). Checked 2026-12-27: **no maker documents "ask the assistant to add a server"**, and none of these was tried. The basis is two documented facts: the program runs commands or edits the person's files (with approval outside the project), and it takes a server by the command or settings file in the table above ([Claude Code permission modes](https://code.claude.com/docs/en/permission-modes), [Codex approvals](https://developers.openai.com/codex/agent-approvals-security), [Gemini CLI shell tool](https://geminicli.com/docs/tools/shell), [Devin permissions](https://docs.devin.ai/cli/reference/permissions), [Cursor run modes](https://cursor.com/docs/agent/security/run-modes)). Claude Code's quickstart asks for the command to be run outside a session: the server appears in the next one.

Chats in a browser or phone (ChatGPT, Claude, Gemini, Grok, Perplexity, Le Chat) cannot add a server from a message. VS Code, Antigravity, Goose, Kiro, Zed, LM Studio and Raycast get no prompt: they have a one-click link or need a step in their own settings, or their docs were not clear enough.
