# Architecture

The contract every part of the app follows. Change it here first, then in code.

## Goals

- A visitor opens the site, drops bank statements into a chat, confirms the result and sees analytics within minutes. No sign-up.
- The same code runs hosted (with AI limits) and self-hosted (no limits, own AI model).
- Least code that does the job. Reuse the existing dashboard and its design. No billing, bank integrations, marketing pages or onboarding systems.

## Stack

Next.js App Router, React, TypeScript strict, plain CSS (`globals.css`), recharts. Added: `node:sqlite` (no native deps), `zod`, `vitest`, Vercel AI SDK (chat, provider-neutral), `quickjs-emscripten` (sandbox), `@modelcontextprotocol/sdk`. One process, one persistent disk, one Docker image.

## Storage and isolation (`src/lib/db/`)

`DATA_DIR` (default `./data`, git-ignored) holds:

- `app.db`: users (id, created_at, access_key_hash), sessions (token hash), AI usage, rate-limit counters, OAuth clients/codes/tokens (hashes only). Never financial data.
- `users/<userId>.db`: ALL financial data and chats of one user. One file per user is the isolation boundary: `openUserDb(userId)` is the only way in, it validates the id format, and no query ever spans users. Deleting the account deletes the file (and `-wal`/`-shm`) and every `app.db` row of that user.

Schema versions through `PRAGMA user_version` with ordered migrations.

## Identity (`src/lib/auth/`)

- Anonymous by default. A user is created on the first WRITE (upload, chat message, demo load, manual transaction), never on a page view, so bots create nothing. HttpOnly, SameSite=Lax, Secure (in production) cookie with a random 256-bit token, 1 year, stored hashed.
- Access key: a random secret (>=128 bits) shown on demand in Settings; it restores the account on another device or after cookies are cleared. Stored hashed, can be regenerated. No email, no password.
- `getUserId()` (nullable, for pages) and `requireUserId()` (for route handlers). State-changing routes check the `Origin` header.

## Dataset (`src/lib/dataset/`)

`getDataset(userId): BankDataset` returns the same shape the dashboard already consumes. Raw money is stored in the account currency; conversion happens on read.

- Pivot currency is EUR: `amountPivot`, `balanceAfterPivot`, `ratesToPivot` replace the former `*Pln` fields. The user picks any supported display currency, saved per user.
- Rates: public ECB feed through frankfurter.dev plus NBU for UAH, cached daily in `app.db`, with bundled fallback rates. No user data goes out in these requests.
- Accounts can be flagged as cash, investment, debt or deposit; the matching dashboard toggles stay.
- Category: manual edit > user rule > import value. User rules (`contains` text -> category) apply to past and future rows.

## Sandbox (`src/lib/sandbox/`)

`runSandboxed({ code, input, timeoutMs, memoryBytes }): Promise<{ ok, value | error, logs }>`. QuickJS compiled to WASM, run inside a worker thread that is terminated on timeout. No network, filesystem, `process`, timers or host functions; JSON in, JSON out, output size capped. Every piece of AI-written code runs here and nowhere else. Never `eval`, `new Function`, `node:vm` or child processes.

## Import (`src/lib/import/`)

1. Upload: CSV/TSV/TXT (encoding detection incl. cp1250/cp1251), XLS/XLSX, PDF with a text layer. Size and count limits. Each file becomes `{ name, format, rows: string[][], text }`, kept in the user's db only until its import is confirmed or discarded (or 7 days).
2. Fingerprint: hash of the format plus the normalized header/structure (never of values).
3. Known fingerprint: the saved recipe parses the file with NO AI call.
4. New fingerprint: the AI sees only the header, layout and a few sample rows with account/card/person identifiers masked, and writes `parse(file) -> { accounts, transactions }` in JavaScript. It runs in the sandbox over the full file. Validation (dates, amounts, running balance when present, row counts) goes back to the AI to fix, bounded attempts.
5. Post-processing in our code, not the AI: duplicates (against this batch and stored rows, keeping genuine identical purchases inside one file), internal transfers between own accounts, refunds linked to purchases.
6. Categories: built-in generic rules, then user rules, then the AI for the remaining UNIQUE merchant names only.
7. Result is a draft. The user reviews, edits, and confirms in the UI. Only that UI action commits; no agent tool can. Confirming saves the recipe and learned rules. Imports can be undone.

## Agent tools (`src/lib/agent/`)

One registry, used by the built-in chat and by MCP, so both have the same abilities:

```ts
interface ToolContext { userId: string; source: "chat" | "mcp"; scopes: ReadonlySet<"read" | "write">; lang: "uk" | "en" }
interface AgentTool<I> { name: string; description: string; scope: "read" | "write"; input: z.ZodType<I>; execute(ctx: ToolContext, input: I): Promise<unknown> }
```

`userId` always comes from the context, never from tool input. Analytical results state the period, currency, filters and row counts they rest on. `run_analysis` runs agent-written JavaScript over the user's transactions in the sandbox and returns the result with its code, so the user can check any figure. Write tools create drafts or small reversible edits; none deletes data.

## AI limits (`src/lib/ai/`)

- `AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY`, `AI_BASE_URL`: Anthropic, OpenAI, or any OpenAI-compatible server (Ollama and others).
- Weekly token allowance per user (`AI_WEEKLY_TOKENS`, 0 = unlimited, the self-host default), a global USD cap per day and month (`AI_DAILY_BUDGET_USD`, `AI_MONTHLY_BUDGET_USD`, 0 = none), plus a per-IP cap so that new anonymous accounts do not reset the allowance. IPs are stored only as a keyed hash with short retention.
- Allowance is reserved before a request and settled with real usage after it, so parallel requests cannot overspend. Every step of an agent loop counts.
- When the allowance ends only AI stops; the UI offers MCP or the reset date. No key configured: the app works without AI and says so.

## MCP (`/api/mcp`)

Streamable HTTP. OAuth 2.1 with PKCE, dynamic client registration and protected-resource metadata for ChatGPT and Claude; personal tokens for Claude Code, Codex and others. The user approves scopes (read, or read and write) on a consent page and can revoke each connection. Tokens are stored hashed and bound to one user.

## Privacy

A plain-language privacy page states what is stored, what goes to the AI provider and when. Export everything as JSON and transactions as CSV; delete everything at once. Never log financial data, prompts, file contents, tokens or keys.

## Conventions

- UI text only through `src/lib/i18n.ts`, Ukrainian and English. Code, comments, docs and commits in English; Conventional Commits.
- Tests next to code as `*.test.ts` (vitest). All fixtures are synthetic.
- No personal data of the author or any real person anywhere: code, tests, docs, history.
