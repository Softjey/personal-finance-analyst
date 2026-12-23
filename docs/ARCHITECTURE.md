# Architecture

The contract every part of the app follows. Change it here first, then in code.

## Goals

- A visitor opens the site, drops bank statements into a chat, confirms the result and sees analytics within minutes. No sign-up.
- The same code runs hosted (with AI limits) and self-hosted (no limits, own AI model).
- Least code that does the job. Reuse the existing dashboard and its design. No billing, bank integrations, marketing pages or onboarding systems.

## Stack

Next.js App Router, React, TypeScript strict, plain CSS (`globals.css`), recharts. Added: `node:sqlite` (no native deps, Node 24+), `zod`, `vitest`, Vercel AI SDK (chat, provider-neutral), `quickjs-emscripten` (sandbox), `@modelcontextprotocol/sdk`. One process, one persistent disk, one Docker image.

## Storage and isolation (`src/lib/db/`)

`DATA_DIR` (default `./data`, git-ignored) holds:

- `app.db`: users (id, created_at, access_key_hash), sessions (token hash), AI usage, rate-limit counters, OAuth clients/codes/tokens (hashes only). Never financial data.
- `users/<userId>.db`: ALL financial data and chats of one user. One file per user is the isolation boundary: `openUserDb(userId)` is the only way in, it validates the id format, and no query ever spans users. Deleting the account deletes the file (and `-wal`/`-shm`) and every `app.db` row of that user.

Schema versions through `PRAGMA user_version` with ordered migrations (`migrations.ts`; append, never edit). `openUserDb` also refuses ids with no `users` row, so a deleted account cannot reappear. Handles are cached: never close one, and do not hold one across an `await`.

`ai_usage` rows survive account deletion with `user_id` set to NULL, so deleting an account cannot reset the global budget or the per-IP cap.

## Identity (`src/lib/auth/`)

- Anonymous by default. A user is created on the first WRITE (upload, chat message, demo load, manual transaction), never on a page view, so bots create nothing; one address can create at most 30 users an hour. HttpOnly, SameSite=Lax, Secure (in production) cookie with a random 256-bit token, 1 year, stored hashed.
- Access key: a random secret (>=128 bits) shown on demand in Settings; it restores the account on another device or after cookies are cleared. Stored hashed, can be regenerated. No email, no password.
- `getUserId()` (nullable, never creates) and `requireUserId()` (route handlers that write; creates the anonymous user). `startSession(userId)` / `endSession()` sign this browser in or out; `findUserByAccessKey`, `regenerateAccessKey` and `deleteUser` live in `session.ts`, free of request context.
- State-changing routes return `requireSameOrigin(request)` when it is not null.

## Dataset (`src/lib/dataset/`)

`getDataset(userId | null): Promise<BankDataset>` returns `{ accounts, transactions, ratesToPivot, displayCurrency, isDemo }` (`src/types/bank.ts`). Raw money is stored in the account currency; conversion happens on read. All writes go through `store.ts` (accounts, transactions, planned rows, category rules, settings).

- Balances are derived. An account stores one known balance and its date (from a statement; without a date it is the opening balance); the opening balance and every row's running balance follow from the transactions.
- Without a saved display currency, the currency with the most rows is shown.

- Pivot currency is EUR: `amountPivot`, `balanceAfterPivot`, `ratesToPivot` replace the former `*Pln` fields. The user picks any supported display currency, saved per user.
- Rates: public ECB feed through frankfurter.dev plus NBU for UAH and the currencies the ECB does not quote, cached daily in `app.db`, with bundled fallback rates (`RATES_OFFLINE=1` never calls the feeds). No user data goes out in these requests.
- Accounts have a type: bank, cash, investment, debt or deposit; the matching dashboard toggles stay. The business-tax toggle is off by default and shown only with Business accounts.
- Category: manual edit > user rule > import value. User rules (`contains` text -> category) apply to past and future rows, because they are resolved on read. Built-in rules for new rows: `categorize()` in `src/lib/categorize.ts`.

## Demo (`src/lib/demo/`)

A deterministic synthetic generator (13 months up to today). Demo accounts are flagged `is_demo`; `POST /api/demo` loads them, `DELETE /api/demo` removes them and nothing else.

## Sandbox (`src/lib/sandbox/`)

`runSandboxed({ code, entry, input, timeoutMs, memoryBytes, owner }): Promise<{ ok, value | error, logs }>`: `code` is a script that defines the function `entry`; `owner` is the user id, so one user holds one run slot and a few queue places at most. QuickJS compiled to WASM, run inside a worker thread that is terminated on timeout. No network, filesystem, `process`, timers or host functions; JSON in, JSON out, output size capped. Every piece of AI-written code runs here and nowhere else. Never `eval`, `new Function`, `node:vm` or child processes.

## Import (`src/lib/import/`)

1. Upload: CSV/TSV/TXT (encoding detection incl. cp1250/cp1251), XLS/XLSX, PDF with a text layer. Size and count limits. Each file becomes `{ name, format, rows: string[][], text }`, kept in the user's db only until its import is confirmed or discarded (or 7 days).
   Parsing runs in a worker thread with wall-clock and memory limits and a small concurrency cap. HTML and Excel XML tables saved as `.xls` are read too.
2. Fingerprint: hash of the format plus the normalized header/structure (never of values).
3. Known fingerprint: the saved recipe parses the file with NO AI call.
4. New fingerprint: the AI sees only the header, layout and a few sample rows with account/card/person identifiers masked, and writes `parse(file) -> { accounts, transactions }` in JavaScript. It runs in the sandbox over the full file. Validation (dates, amounts, running balance when present, row counts) goes back to the AI to fix, bounded attempts.
5. Post-processing in our code, not the AI: duplicates (against this batch and stored rows, keeping genuine identical purchases inside one file), internal transfers between own accounts, refunds linked to purchases.
6. Categories: built-in generic rules, then user rules, then the AI for the remaining UNIQUE merchant names only.
7. Result is a draft. The user reviews, edits, and confirms in the UI. Only that UI action commits; no agent tool can. Confirming saves the recipe and learned rules. Imports can be undone.

### Import service (`src/lib/import/service/`)

- `saveUploads`, `runParser` / `parseWithRecipe` (issues and samples come back masked), `buildDraft`, `appendTransactions` (structured input from agents, 200 rows per call), `getDraft` (paged), `updateDraft`, `listUncategorizedMerchants` / `applyCategories`, `discardDraft`, `listImports`, `undoImport`. All take the user id first.
- A draft stores only the parsed files and the user's edits. Accounts, duplicates, transfers, refunds and categories are computed from them and the stored data on every read, and once more inside the confirming transaction.
- `confirmDraft(request, userId, draftId)` accepts only the request of `POST /api/import/drafts/<id>/confirm`. It refuses (`unresolved`) while an account question or a possible duplicate has no answer. Ambiguous transfers stay unlinked unless the user links them.
- Accounts keep the last 4 digits and a per-user salted HMAC of the full number. A hash match comes first; matching last digits without it is a question. Numberless accounts are recognised by the file layout (`source_key`).
- Confirming removes demo data, saves recipes and learned rules, deletes the raw files, and keeps only a summary of the draft as the import record. Undo removes its rows, the accounts it created if empty, and the transfer and refund links to them.
- Routes (`/api/import/`): `uploads` (GET, POST multipart `files`), `uploads/[id]` (DELETE), `drafts` (GET, POST `{uploadIds}`), `drafts/[id]` (GET `?offset&limit&filter&account&search`, PATCH `{edits}`, DELETE), `drafts/[id]/confirm`, `imports`, `imports/[id]/undo` (POST). Errors are `{ error: code }`.

## Agent tools (`src/lib/agent/`)

One registry, used by the built-in chat and by MCP, so both have the same abilities:

```ts
interface ToolContext { userId: string; source: "chat" | "mcp"; scopes: ReadonlySet<"read" | "write">; lang: "uk" | "en" }
interface AgentTool<I> { name: string; description: string; scope: "read" | "write"; input: z.ZodType<I>; execute(ctx: ToolContext, input: I): Promise<unknown> }
```

Tool arrays live in `tools/{import,analytics,transactions}.ts`; `registry.ts` offers `toolsFor(ctx)` and `runTool(ctx, name, rawInput)` (scope check and input validation). `userId` always comes from the context, never from tool input. Analytical results state the period, currency, filters and row counts they rest on. `run_analysis` runs agent-written JavaScript over the user's transactions in the sandbox and returns the result with its code, so the user can check any figure. Write tools create drafts or small reversible edits; none deletes data.

## AI limits (`src/lib/ai/`)

- `AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY`, `AI_BASE_URL`, `AI_EFFORT`: Anthropic, OpenAI, or any OpenAI-compatible server (Ollama and others). Anything a visitor triggers calls `getMeteredModel({ userId, ip })`, which reserves and settles around every model call, so every step of an agent loop counts. OpenAI is told not to store requests, and provider errors are stripped of the request before anyone can log them.
- Weekly allowance per user (`AI_WEEKLY_TOKENS`, 0 = unlimited, the self-host default), counted in cost-weighted tokens (cost divided by the input price), a per-IP cap so that new anonymous accounts do not reset it, and a global USD cap per UTC day and month (`AI_DAILY_BUDGET_USD`, `AI_MONTHLY_BUDGET_USD`, 0 = none). A budget with a model of unknown price stops the server at start. IPs come only from a header the proxy overwrites, are stored as a keyed hash and are dropped after a week.
- Allowance is reserved before a request and settled with real usage after it, so parallel requests cannot overspend.
- `rateLimit(key, limit, windowMs)` is the general limiter for uploads, access-key attempts and OAuth.
- When the allowance ends only AI stops; the UI offers MCP or the reset date. No key configured: the app works without AI and says so. Costs: `docs/COSTS.md`.

## MCP (`/api/mcp`)

Streamable HTTP. OAuth 2.1 with PKCE, dynamic client registration and protected-resource metadata for ChatGPT and Claude; personal tokens for Claude Code, Codex and others. The user approves scopes (read, or read and write) on a consent page and can revoke each connection. Tokens are stored hashed and bound to one user.

## Privacy

A plain-language privacy page states what is stored, what goes to the AI provider and when. Export everything as JSON and transactions as CSV; delete everything at once. Never log financial data, prompts, file contents, tokens or keys.

## Conventions

- UI text only through `src/lib/i18n.ts`, Ukrainian and English; each feature has its own `src/lib/i18n/<feature>.ts` and `src/app/styles/<feature>.css`. Code, comments, docs and commits in English; Conventional Commits.
- Tests next to code as `*.test.ts` (vitest). All fixtures are synthetic.
- No personal data of the author or any real person anywhere: code, tests, docs, history.
